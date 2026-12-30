import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const MESSAGES: Record<Locale, Record<string, string>> = {
  zh: {
    appTitle: '集成与自动化中心',
    appTitleShort: '集成中心',
    tabOverview: '概览',
    tabConnectors: '入站连接器',
    tabLogs: '投递日志',
    newConnector: '新建连接器',
    newConnectorShort: '新建',
    settings: '告警设置',
    searchConnectors: '搜索连接器名称、Slug 或来源...',
    searchLogs: '搜索事件、标题、连接器或错误...',
    kpiActiveConnectors: '活跃连接器',
    kpiDeliveries24h: '24h 投递总数',
    kpiSuccessRate: '24h 成功率',
    kpiAvgLatency: '平均处理耗时',
    trendTitle: '近 7 天投递趋势',
    providerDistTitle: '近 7 天来源分布',
    noDataYet: '暂无数据',
    statusAll: '全部状态',
    statusSuccess: '成功',
    statusPartial: '部分失败',
    statusFailed: '失败',
    statusSkipped: '已跳过',
    statusRejected: '验签拒绝',
    statusAggregated: '聚合去重',
    statusSuppressed: '静默抑制',
    enabled: '已启用',
    disabled: '已停用',
    copyUrl: '复制入站 URL',
    copied: '已复制',
    testEvent: '测试模拟',
    manageRules: '规则与配置',
    rulesUnit: '条规则',
    deliveries24hUnit: '次 / 24h',
    failedUnit: '次失败',
    readOnlyBadge: '只读',
    adminBadge: '管理员',
    save: '保存',
    cancel: '取消',
    close: '关闭',
    delete: '删除',
    edit: '编辑',
    create: '创建',
    exportCsv: '导出 CSV',
    clearLogs: '清空日志',
    filter: '筛选',
    reset: '重置',
    allConnectors: '全部连接器',
    replay: '一键重放',
    convertToTask: '转为跟进任务',
    confirmToggleEnable: '确定启用连接器「{name}」吗？启用后将开始接收外部 Webhook 请求。',
    confirmToggleDisable: '确定停用连接器「{name}」吗？停用后新入站请求将被拒绝（HTTP 403）。',
    confirmRotateSecret: '确定重置「{name}」的签名密钥？旧密钥将立即失效，需同步更新外部平台配置。',
    confirmDeleteConnector: '确定删除连接器「{name}」？关联的路由规则和投递日志将一并永久删除。',
    confirmDeleteRule: '确定删除路由规则「{name}」吗？',
    confirmReplay: '确定重放这条投递记录（{event}）吗？将使用当前连接器的最新路由规则重新执行。',
    confirmClearLogs: '确定清空当前筛选范围的投递日志吗？此操作不可恢复。',
    connectorBasic: '基础信息与密钥',
    connectorRules: '路由规则',
    connectorGuide: '接入指引',
    connectorName: '连接器名称',
    connectorSlug: '自定义 Slug（可选）',
    connectorProvider: '来源平台模板',
    connectorDesc: '描述说明',
    connectorSecret: '签名密钥（Secret）',
    revealSecret: '显示',
    hideSecret: '隐藏',
    rotateSecret: '重置密钥',
    inboundUrl: '公开免登录入站 URL',
    curlExample: 'cURL 示例',
    addRule: '新增规则',
    noRulesYet: '暂未配置路由规则，入站事件将被记录为「已跳过」',
    ruleName: '规则名称',
    rulePriority: '优先级（数字越小越先执行）',
    ruleEvents: '匹配事件类型（逗号分隔，留空匹配全部）',
    ruleConditions: '字段路径条件（全部满足）',
    addCondition: '添加条件',
    actionMessage: '动作 A：机器人推送 Markdown 卡片',
    actionTask: '动作 B：自动创建任务',
    actionOutbound: '动作 C：出站 HTTP Webhook 转发',
    stormGuardTitle: '防风暴与静默窗口',
    dedupWindowLabel: '同指纹聚合去重窗口',
    dedupOff: '关闭',
    dedup1m: '1 分钟 (60s)',
    dedup5m: '5 分钟 (300s)',
    dedup15m: '15 分钟 (900s)',
    dedup30m: '30 分钟 (1800s)',
    dedupCustom: '自定义秒数',
    dedupKeyLabel: '去重指纹模板',
    quietHoursLabel: '静默维护时段',
    quietStartLabel: '开始时间',
    quietEndLabel: '结束时间',
    quietBypassLabel: '严重告警（critical / error）穿透静默窗口',
    outboundUrlLabel: '目标 Webhook URL（http/https）',
    outboundMethodLabel: '请求方法',
    outboundHeadersLabel: '自定义请求头（敏感头日志自动脱敏）',
    addHeader: '添加请求头',
    outboundBodyLabel: 'JSON Body 模板（留空发送标准化事件 JSON）',
    fillOutboundSample: '填入 JSON 样例',
    outboundTimeoutLabel: '超时 (ms)',
    outboundRetriesLabel: '失败重试次数 (0–3)',
    quickVarsLabel: '快捷插入变量',
    cardPreviewTitle: '聊天卡片实时预览',
    cardPreviewShow: '展开预览',
    cardPreviewHide: '收起预览',
    outboundPreviewTitle: '预览出站 JSON Body',
    viewDeliveryBtn: '查看投递详情',
    targetTypeUser: '私信指定成员',
    targetTypeGroup: '推送到群组',
    selectUsers: '选择成员',
    selectGroup: '选择目标群组',
    selectGroupBtn: '选择群组',
    noGroupSelected: '未选择目标群组',
    noUsersSelected: '未选择成员',
    selectProject: '选择目标项目',
    msgTitleTemplate: '消息标题模板（纯文本加粗）',
    msgBodyTemplate: '消息正文模板（支持 {{event}} {{title}} {{actor}} {{repo}} {{summary}}）',
    taskTitleTemplate: '任务标题模板',
    taskContentTemplate: '任务描述模板',
    simulatorTitle: '发送测试事件模拟器',
    simulatorSample: '选择预置样例',
    simulatorInvalidSig: '模拟错误签名（验证 401 拦截）',
    simulatorSend: '签名并真实投递',
    simulatorResult: '实时投递结果',
    deliveryDetail: '投递日志详情',
    normalizedSummary: '标准化事件解析',
    matchedRulesLabel: '命中规则与动作结果',
    requestHeadersLabel: '请求头快照（已脱敏）',
    rawPayloadLabel: '原始 JSON Payload',
    alertSettingsTitle: '异常告警与机器人设置',
    alertEnabledLabel: '开启投递失败私信告警',
    alertDebounceLabel: '防抖间隔（分钟）',
    alertAdminsLabel: '告警接收人（留空默认管理员）',
    botStatusLabel: '集成助手机器人状态',
    botReady: '已就绪',
    botPending: '待初始化',
    initBotNow: '立即初始化机器人',
  },
  en: {
    appTitle: 'Webhook & DevOps Hub',
    appTitleShort: 'Webhook Hub',
    tabOverview: 'Overview',
    tabConnectors: 'Connectors',
    tabLogs: 'Deliveries',
    newConnector: 'New Connector',
    newConnectorShort: 'New',
    settings: 'Alert Settings',
    searchConnectors: 'Search connector name, slug, or provider...',
    searchLogs: 'Search event, title, connector, or error...',
    kpiActiveConnectors: 'Active Connectors',
    kpiDeliveries24h: '24h Deliveries',
    kpiSuccessRate: '24h Success Rate',
    kpiAvgLatency: 'Avg Latency',
    trendTitle: '7-Day Delivery Trend',
    providerDistTitle: '7-Day Source Breakdown',
    noDataYet: 'No data yet',
    statusAll: 'All Status',
    statusSuccess: 'Success',
    statusPartial: 'Partial',
    statusFailed: 'Failed',
    statusSkipped: 'Skipped',
    statusRejected: 'Rejected',
    statusAggregated: 'Aggregated',
    statusSuppressed: 'Suppressed',
    enabled: 'Enabled',
    disabled: 'Disabled',
    copyUrl: 'Copy Inbound URL',
    copied: 'Copied',
    testEvent: 'Test',
    manageRules: 'Configure',
    rulesUnit: 'rules',
    deliveries24hUnit: '/ 24h',
    failedUnit: 'failed',
    readOnlyBadge: 'Read-only',
    adminBadge: 'Admin',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    delete: 'Delete',
    edit: 'Edit',
    create: 'Create',
    exportCsv: 'Export CSV',
    clearLogs: 'Clear Logs',
    filter: 'Filter',
    reset: 'Reset',
    allConnectors: 'All Connectors',
    replay: 'Replay',
    convertToTask: 'Create Follow-Up Task',
    confirmToggleEnable: 'Enable connector "{name}"? It will accept incoming webhook requests.',
    confirmToggleDisable: 'Disable connector "{name}"? Incoming requests will be rejected (HTTP 403).',
    confirmRotateSecret: 'Rotate secret for "{name}"? The old secret will stop working immediately.',
    confirmDeleteConnector: 'Delete connector "{name}"? All routing rules and delivery logs will be permanently deleted.',
    confirmDeleteRule: 'Delete routing rule "{name}"?',
    confirmReplay: 'Replay delivery ({event}) using current routing rules?',
    confirmClearLogs: 'Clear delivery logs matching the current filter? This cannot be undone.',
    connectorBasic: 'General & Secret',
    connectorRules: 'Routing Rules',
    connectorGuide: 'Setup Guide',
    connectorName: 'Connector Name',
    connectorSlug: 'Custom Slug (optional)',
    connectorProvider: 'Provider Template',
    connectorDesc: 'Description',
    connectorSecret: 'Signing Secret',
    revealSecret: 'Reveal',
    hideSecret: 'Hide',
    rotateSecret: 'Rotate Secret',
    inboundUrl: 'Public Inbound URL',
    curlExample: 'cURL Example',
    addRule: 'Add Rule',
    noRulesYet: 'No routing rules configured yet. Incoming events will be logged as Skipped.',
    ruleName: 'Rule Name',
    rulePriority: 'Priority (lower runs first)',
    ruleEvents: 'Event Types (comma-separated, empty = all)',
    ruleConditions: 'Field Path Conditions (AND)',
    addCondition: 'Add Condition',
    actionMessage: 'Action A: Bot Markdown Card',
    actionTask: 'Action B: Auto-Create Task',
    actionOutbound: 'Action C: Outbound HTTP Webhook',
    stormGuardTitle: 'Storm Prevention & Quiet Hours',
    dedupWindowLabel: 'Fingerprint Deduplication Window',
    dedupOff: 'Off',
    dedup1m: '1 min (60s)',
    dedup5m: '5 min (300s)',
    dedup15m: '15 min (900s)',
    dedup30m: '30 min (1800s)',
    dedupCustom: 'Custom seconds',
    dedupKeyLabel: 'Dedup Fingerprint Template',
    quietHoursLabel: 'Quiet Maintenance Hours',
    quietStartLabel: 'Start',
    quietEndLabel: 'End',
    quietBypassLabel: 'Allow critical / error alerts to bypass quiet hours',
    outboundUrlLabel: 'Target Webhook URL (http/https)',
    outboundMethodLabel: 'HTTP Method',
    outboundHeadersLabel: 'Custom Headers (sensitive values masked in logs)',
    addHeader: 'Add Header',
    outboundBodyLabel: 'JSON Body Template (empty = normalized event JSON)',
    fillOutboundSample: 'Fill JSON Sample',
    outboundTimeoutLabel: 'Timeout (ms)',
    outboundRetriesLabel: 'Max Retries (0–3)',
    quickVarsLabel: 'Quick Insert Variables',
    cardPreviewTitle: 'Live Chat Card Preview',
    cardPreviewShow: 'Show Preview',
    cardPreviewHide: 'Hide Preview',
    outboundPreviewTitle: 'Preview Outbound JSON Body',
    viewDeliveryBtn: 'View Delivery Details',
    targetTypeUser: 'Direct Message Users',
    targetTypeGroup: 'Group Chat',
    selectUsers: 'Select Users',
    selectGroup: 'Target Group',
    selectGroupBtn: 'Select Group',
    noGroupSelected: 'No group selected',
    noUsersSelected: 'No users selected',
    selectProject: 'Select Target Project',
    msgTitleTemplate: 'Card Title Template (bold plain text)',
    msgBodyTemplate: 'Card Body Template ({{event}} {{title}} {{actor}} {{repo}} {{summary}})',
    taskTitleTemplate: 'Task Title Template',
    taskContentTemplate: 'Task Description Template',
    simulatorTitle: 'Signed Test Event Simulator',
    simulatorSample: 'Sample Payload',
    simulatorInvalidSig: 'Simulate invalid signature (verify HTTP 401)',
    simulatorSend: 'Sign & Send Live Test',
    simulatorResult: 'Delivery Result',
    deliveryDetail: 'Delivery Details',
    normalizedSummary: 'Normalized Event',
    matchedRulesLabel: 'Matched Rules & Actions',
    requestHeadersLabel: 'Sanitized Request Headers',
    rawPayloadLabel: 'Raw JSON Payload',
    alertSettingsTitle: 'Failure Alerts & Bot Settings',
    alertEnabledLabel: 'Notify admins on delivery failure',
    alertDebounceLabel: 'Debounce window (minutes)',
    alertAdminsLabel: 'Alert Recipients (empty = default admins)',
    botStatusLabel: 'Integration Assistant Bot',
    botReady: 'Ready',
    botPending: 'Not Initialized',
    initBotNow: 'Initialize Bot Now',
  },
}

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  if (lower.startsWith('zh')) return 'zh'
  return 'en'
}

const listeners = new Set<(loc: Locale) => void>()
let currentLocale: Locale = 'zh'

export function setAppLocale(loc: Locale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  for (const fn of listeners) fn(loc)
}

interface LocaleContextValue {
  locale: Locale
  t: (key: string, vars?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (key) => MESSAGES.zh[key] ?? key,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>('zh')

  useEffect(() => {
    const qp = new URLSearchParams(window.location.search).get('lang')
    const initial = qp
      ? normalizeLocale(qp)
      : normalizeLocale(navigator.language)
    currentLocale = initial
    setLocale(initial)

    const onUpdate = (next: Locale) => setLocale(next)
    listeners.add(onUpdate)
    return () => {
      listeners.delete(onUpdate)
    }
  }, [])

  const t = (key: string, vars?: Record<string, string | number>): string => {
    let text = MESSAGES[locale][key] ?? MESSAGES.zh[key] ?? key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v))
      }
    }
    return text
  }

  return (
    <LocaleContext.Provider value={{ locale, t }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useI18n(): LocaleContextValue {
  return useContext(LocaleContext)
}
