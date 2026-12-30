import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

const ZH = {
  appTitle: '服务巡检',
  tabMonitors: '监控总览',
  tabIncidents: '故障与维护',
  tabStatusAlerts: '状态页与告警',
  newMonitor: '新建监控',
  newMonitorShort: '新建',
  newIncident: '发布通告',
  newIncidentShort: '通告',

  kpiTotal: '监控总数',
  kpiUp: '正常运行',
  kpiDown: '异常告警',
  kpiAvgUptime: '30天平均可用率',
  kpiSslSub: '证书预警',
  kpiPausedSub: '已暂停',
  kpiOnlineSub: '在线',
  kpiUnresolvedSub: '未解决故障',

  status_all: '全部状态',
  status_up: '正常',
  status_degraded: '波动',
  status_down: '异常',
  status_paused: '已暂停',
  status_pending: '待探测',

  type_all: '全部类型',
  type_http: 'HTTP/HTTPS',
  type_tcp: 'TCP 端口',
  type_dns: 'DNS 解析',
  type_heartbeat: 'Heartbeat 心跳',

  groupAll: '全部分组',
  searchMonitorsPlaceholder: '搜索服务名称、目标地址或分组…',
  resetFilter: '重置',
  filterBtn: '筛选',
  exportSla: '导出 SLA Excel',
  probeNow: '立即探测',
  probing: '探测中…',
  pause: '暂停',
  resume: '恢复',
  edit: '编辑',
  delete: '删除',
  save: '保存',
  cancel: '取消',
  close: '关闭',
  copy: '复制',
  copied: '已复制',

  avgLatency: '平均延迟',
  uptime24h: '24h 可用率',
  uptime30d: '30d 可用率',
  sslDays: 'SSL 剩余',
  sslDaysUnit: '天',
  sslExpired: 'SSL 已过期',
  demoBadge: '演示',
  heartbeatPushUrl: '心跳推入地址（免登录）',
  responseChartTitle: '近 30 次响应延迟趋势 (ms)',
  checkLogsTitle: '近期巡检日志',
  createEmergencyTask: '创建应急/复盘任务',
  relatedIncidentsTitle: '关联故障记录',
  noMonitorsTitle: '暂无监控项',
  noMonitorsDesc: '点击右上角「新建监控」添加 HTTP/HTTPS、TCP、DNS 或 Heartbeat 服务监控',

  incKind_all: '全部类型',
  incKind_incident: '故障事件',
  incKind_maintenance: '计划维护',
  incStatus_investigating: '调查中',
  incStatus_identified: '已定位',
  incStatus_monitoring: '监控观察',
  incStatus_resolved: '已恢复',
  incStatus_scheduled: '计划中',
  incStatus_in_progress: '维护中',
  incStatus_completed: '已完成',
  sev_minor: '轻度',
  sev_major: '严重',
  sev_critical: '致命',
  sev_maintenance: '维护',
  autoDetected: '自动捕获',
  manualNotice: '人工发布',
  mttrLabel: 'MTTR',
  addTimelineUpdate: '追加进度更新',
  timelineTitle: '处置时间线',
  noIncidentsTitle: '暂无故障或维护通告',
  noIncidentsDesc: '所有监控服务平稳运行，也可以主动发布故障通告或计划维护窗口',

  statusPageSection: '免登录公开状态页',
  newStatusPage: '新建状态页',
  openPublicPage: '预览公开页',
  shareAndEmbed: '分享与嵌入',
  shareModalTitle: '分享公开状态页',
  shareTabLink: '链接与二维码',
  shareTabEmbed: '嵌入网站 (iframe)',
  shareDirectLinkLabel: '公开状态页直链（免登录访问）',
  shareQrHint: '使用手机扫码或复制直链分享，外部客户与成员可免登录实时查看服务可用率。',
  shareUnpublishedHint: '当前状态页未开启公开访问，请先在编辑中开启「公开访问（免登录）」。',
  copyDirectLink: '复制直链',
  copyEmbedCode: '复制嵌入代码',
  embedCodeLabel: 'iframe 嵌入代码',
  embedResizeHint: '高度自适应：父页面监听 message 事件，当 e.data.type === "uptime:resize" 时同步设置 iframe 高度。',
  embedSettingsTitle: 'iframe 嵌入参数',
  embedHideHeader: '隐藏顶部标题栏',
  embedTheme: '嵌入主题',
  embedThemeAuto: '跟随宿主',
  embedThemeLight: '浅色',
  embedThemeDark: '深色',
  embedLang: '嵌入语言',
  embedLangAuto: '自动',
  uploadLogo: '上传品牌 Logo',
  logoHint: '仅支持 PNG / JPG / WebP / GIF（≤ 2MB，严禁 SVG）',

  alertPolicySection: '告警策略与值班联动',
  alertEnabledLabel: '启用故障翻转机器人推送',
  sslAlertEnabledLabel: '启用 SSL 证书到期预警（30 / 14 / 7 天）',
  recipientsLabel: '固定告警接收成员',
  pickMembers: '选择成员',
  recipientGroupsLabel: '告警通知群组',
  pickGroups: '选择群组',
  oncallSectionLabel: '联动 oncall 排班插件（可选）',
  oncallScheduleSlugLabel: '排班组标识 (slug)',
  testAlertBtn: '发送测试告警',
  saveSettingsBtn: '保存配置',

  slaExportSection: '月度 SLA 可用率报表导出',
  slaExportDesc: '导出双工作表真 Excel（.xlsx）：包含「服务 SLA 汇总」与「故障事件明细」',
  exportStartDate: '开始日期',
  exportEndDate: '结束日期',
  exportXlsxBtn: '导出 Excel (.xlsx)',
  exportCsvBtn: '导出 CSV',

  pubOperational: '所有系统运行正常',
  pubDegraded: '部分服务存在波动或降级',
  pubOutage: '部分核心服务出现异常',
  pubMaintenance: '系统处于计划维护窗口',
  pub90dUptime: '近 90 天整体可用率',
  pubDaysAgo: '90 天前',
  pubToday: '今天',
  pubNoData: '暂无记录',
  pubDowntimeMin: '宕机分钟',
  pubRecentNotices: '近期故障与维护通告',
  pubNoNotices: '近期无异常或维护通告',
  pubNotFoundTitle: '状态页不存在或未发布',
  pubNotFoundDesc: '请确认链接地址是否正确，或联系服务管理员开启公开状态页。',
  pubPoweredBy: 'Powered by Service Uptime',
} as const

const EN: Record<keyof typeof ZH, string> = {
  appTitle: 'Uptime',
  tabMonitors: 'Monitors',
  tabIncidents: 'Incidents',
  tabStatusAlerts: 'Status & Alerts',
  newMonitor: 'New Monitor',
  newMonitorShort: 'New',
  newIncident: 'New Notice',
  newIncidentShort: 'Notice',

  kpiTotal: 'Total Monitors',
  kpiUp: 'Operational',
  kpiDown: 'Alerting',
  kpiAvgUptime: '30d Avg Uptime',
  kpiSslSub: 'SSL Expiring',
  kpiPausedSub: 'Paused',
  kpiOnlineSub: 'online',
  kpiUnresolvedSub: 'Unresolved',

  status_all: 'All Status',
  status_up: 'Up',
  status_degraded: 'Degraded',
  status_down: 'Down',
  status_paused: 'Paused',
  status_pending: 'Pending',

  type_all: 'All Types',
  type_http: 'HTTP/HTTPS',
  type_tcp: 'TCP Port',
  type_dns: 'DNS Record',
  type_heartbeat: 'Heartbeat Push',

  groupAll: 'All Groups',
  searchMonitorsPlaceholder: 'Search monitor name, target or group…',
  resetFilter: 'Reset',
  filterBtn: 'Filter',
  exportSla: 'Export SLA Excel',
  probeNow: 'Probe Now',
  probing: 'Probing…',
  pause: 'Pause',
  resume: 'Resume',
  edit: 'Edit',
  delete: 'Delete',
  save: 'Save',
  cancel: 'Cancel',
  close: 'Close',
  copy: 'Copy',
  copied: 'Copied',

  avgLatency: 'Avg Latency',
  uptime24h: '24h Uptime',
  uptime30d: '30d Uptime',
  sslDays: 'SSL Left',
  sslDaysUnit: 'd',
  sslExpired: 'SSL Expired',
  demoBadge: 'Demo',
  heartbeatPushUrl: 'Heartbeat Push URL (Public)',
  responseChartTitle: 'Last 30 Response Latencies (ms)',
  checkLogsTitle: 'Recent Check Logs',
  createEmergencyTask: 'Create Follow-Up Task',
  relatedIncidentsTitle: 'Related Incidents',
  noMonitorsTitle: 'No Monitors Yet',
  noMonitorsDesc: 'Click "New Monitor" to add HTTP/HTTPS, TCP, DNS or Heartbeat monitoring.',

  incKind_all: 'All Types',
  incKind_incident: 'Incident',
  incKind_maintenance: 'Maintenance',
  incStatus_investigating: 'Investigating',
  incStatus_identified: 'Identified',
  incStatus_monitoring: 'Monitoring',
  incStatus_resolved: 'Resolved',
  incStatus_scheduled: 'Scheduled',
  incStatus_in_progress: 'In Progress',
  incStatus_completed: 'Completed',
  sev_minor: 'Minor',
  sev_major: 'Major',
  sev_critical: 'Critical',
  sev_maintenance: 'Maintenance',
  autoDetected: 'Auto',
  manualNotice: 'Manual',
  mttrLabel: 'MTTR',
  addTimelineUpdate: 'Post Timeline Update',
  timelineTitle: 'Timeline',
  noIncidentsTitle: 'No Incidents or Maintenance',
  noIncidentsDesc: 'All monitored services are healthy. You can also post a notice or maintenance window.',

  statusPageSection: 'Public Status Pages',
  newStatusPage: 'New Status Page',
  openPublicPage: 'Preview',
  shareAndEmbed: 'Share & Embed',
  shareModalTitle: 'Share Public Status Page',
  shareTabLink: 'Link & QR Code',
  shareTabEmbed: 'Embed (iframe)',
  shareDirectLinkLabel: 'Public Status URL (No Login Required)',
  shareQrHint: 'Scan with a phone or copy the link to share live uptime status without login.',
  shareUnpublishedHint: 'This status page is not published yet. Enable public access in Edit settings first.',
  copyDirectLink: 'Copy URL',
  copyEmbedCode: 'Copy Embed',
  embedCodeLabel: 'iframe Embed Code',
  embedResizeHint: 'Auto-height: listen for message events with e.data.type === "uptime:resize" and apply e.data.height.',
  embedSettingsTitle: 'iframe Embed Options',
  embedHideHeader: 'Hide Header',
  embedTheme: 'Theme',
  embedThemeAuto: 'Auto',
  embedThemeLight: 'Light',
  embedThemeDark: 'Dark',
  embedLang: 'Language',
  embedLangAuto: 'Auto',
  uploadLogo: 'Upload Logo',
  logoHint: 'PNG / JPG / WebP / GIF only (≤ 2MB, no SVG)',

  alertPolicySection: 'Alert Policy & On-Call Integration',
  alertEnabledLabel: 'Push bot alert on monitor state flip',
  sslAlertEnabledLabel: 'SSL certificate expiry alerts (30 / 14 / 7 days)',
  recipientsLabel: 'Fixed Alert Recipients',
  pickMembers: 'Select Users',
  recipientGroupsLabel: 'Alert Groups',
  pickGroups: 'Select Groups',
  oncallSectionLabel: 'Integrate with oncall Plugin (Optional)',
  oncallScheduleSlugLabel: 'Schedule Slug',
  testAlertBtn: 'Send Test Alert',
  saveSettingsBtn: 'Save Policy',

  slaExportSection: 'Monthly SLA Report Export',
  slaExportDesc: 'Export dual-worksheet Excel (.xlsx): Service SLA Summary & Incident Details',
  exportStartDate: 'Start Date',
  exportEndDate: 'End Date',
  exportXlsxBtn: 'Export Excel (.xlsx)',
  exportCsvBtn: 'Export CSV',

  pubOperational: 'All Systems Operational',
  pubDegraded: 'Partial System Degradation',
  pubOutage: 'Service Outage Detected',
  pubMaintenance: 'Scheduled Maintenance in Progress',
  pub90dUptime: '90-Day Overall Uptime',
  pubDaysAgo: '90 days ago',
  pubToday: 'Today',
  pubNoData: 'No data',
  pubDowntimeMin: 'Downtime min',
  pubRecentNotices: 'Recent Incidents & Maintenance',
  pubNoNotices: 'No recent incidents or maintenance notices.',
  pubNotFoundTitle: 'Status Page Not Found',
  pubNotFoundDesc: 'Please check the link or contact the administrator.',
  pubPoweredBy: 'Powered by Service Uptime',
}

export type DictKey = keyof typeof ZH

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  if (
    lower === 'zh' ||
    lower.startsWith('zh-') ||
    lower.startsWith('zh_') ||
    lower === 'cn'
  ) {
    return 'zh'
  }
  return 'en'
}

let currentLocale: AppLocale = 'zh'
const listeners = new Set<(loc: AppLocale) => void>()

export function setAppLocale(loc: AppLocale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

interface LocaleContextValue {
  locale: AppLocale
  t: (key: DictKey) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (key) => ZH[key],
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>('zh')

  useEffect(() => {
    const initial = readInitialLocale()
    currentLocale = initial
    setLocale(initial)
    document.documentElement.lang = initial === 'zh' ? 'zh-CN' : 'en'
    const onChange = (next: AppLocale) => setLocale(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  const dict = locale === 'zh' ? ZH : EN
  return createElement(
    LocaleContext.Provider,
    {
      value: {
        locale,
        t: (key: DictKey) => dict[key],
      },
    },
    children,
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
