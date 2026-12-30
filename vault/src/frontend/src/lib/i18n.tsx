import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const MESSAGES: Record<Locale, Record<string, string>> = {
  zh: {
    appTitle: '密钥保险箱',
    tabCredentials: '凭据库',
    tabAudit: '审计日志',
    tabSettings: '保险库与设置',
    newCredential: '新建凭据',
    newCredentialShort: '新建',
    allVaults: '全部保险库',
    filterAll: '全部',
    filterTotp: '含 2FA',
    filterExpiring: '即将到期/已过期',
    allTypes: '全部类型',
    type_login: '账号密码',
    type_api_key: 'API Key / Token',
    type_server: '服务器 / 数据库',
    type_ssl_cert: 'SSL 证书 / 安全密钥',
    type_secure_note: '安全备注',
    role_viewer: '只读',
    role_editor: '编辑',
    role_admin: '管理',
    strength_none: '未设置',
    strength_weak: '弱',
    strength_fair: '一般',
    strength_good: '良好',
    strength_strong: '强',
    expiryExpired: '已过期 {days} 天',
    expirySoon: '{days} 天后到期',
    expiryOk: '有效（{date}）',
    expiryNone: '长期有效',
    searchPlaceholder: '搜索凭据名称、账号、地址、标签...',
    colTitle: '凭据名称',
    colVault: '保险库',
    colAccount: '账号 / 主机',
    colSecurity: '2FA / 强度',
    colExpiry: '到期轮换',
    colActions: '操作',
    emptyCredentials: '暂无符合条件的凭据',
    emptyCredentialsHint: '可切换保险库筛选，或点击右上角新建凭据',
    noVaultAccess: '您尚未被授权访问任何保险库',
    noVaultAccessHint: '请联系保险箱管理员为您或所在部门分配访问权限',
    loading: '加载中...',
    copied: '已复制到剪贴板（已记录审计日志）',
    copiedPlain: '已复制到剪贴板',
    revealSecret: '显示',
    hideSecret: '隐藏',
    copySecret: '复制',
    fetchTotp: '获取 2FA 动态码',
    totpLiveTitle: '共享 2FA 动态验证码（RFC 6238）',
    totpSecondsLeft: '{s}s 后刷新',
    totpHint: '每次获取或复制动态码均同步写入审计日志',
    auditHint: '敏感内容默认脱敏，显式显示或复制将同步记录不可篡改审计日志',
    openUrl: '打开网址',
    createRotationTask: '创建轮换任务',
    rotationTaskStandalone: '请在工作台应用内使用创建任务功能',
    edit: '编辑',
    delete: '删除',
    cancel: '取消',
    save: '保存',
    saving: '保存中...',
    create: '创建',
    creating: '创建中...',
    confirmDeleteItemTitle: '删除凭据',
    confirmDeleteItemBody: '确定永久删除凭据「{title}」？此操作不可恢复，并会写入审计日志。',
    confirmDeleteVaultTitle: '删除保险库',
    confirmDeleteVaultBody: '确定删除保险库「{name}」及其中的全部凭据？此操作不可恢复。',
    confirmRemoveMemberTitle: '移除权限',
    confirmRemoveMemberBody: '确定移除「{name}」对该保险库的访问权限？',
    fieldVault: '所属保险库',
    fieldType: '凭据类型',
    fieldTitle: '凭据名称',
    fieldTitlePlaceholder: '例如：阿里云生产主账号、微信公众号主号',
    fieldUsername: '登录账号 / 用户名',
    fieldUrl: '登录网址 / 控制台 URL',
    fieldHost: '服务器地址 / Host',
    fieldPort: '端口',
    fieldPassword: '密码',
    fieldApiKey: 'API Key / Access Token',
    fieldTotp: 'TOTP 2FA 密钥（Base32 或 otpauth://totp/...）',
    fieldTotpPlaceholder: '粘贴 Base32 Secret 或 otpauth://totp/... 链接',
    fieldPrivateKey: '私钥（SSH / TLS Private Key）',
    fieldCertificate: '证书正文（PEM Certificate）',
    fieldPassphrase: '私钥口令（Passphrase）',
    fieldNotes: '安全备注（服务端加密存储）',
    fieldTags: '标签（逗号分隔）',
    fieldExpiresAt: '到期 / 建议轮换日期',
    fieldRemindDays: '提前提醒天数',
    leaveBlankKeep: '留空则保留当前已加密内容',
    pwdGenTitle: '强密码生成器',
    pwdGenBtn: '生成强密码',
    pwdGenApply: '填入密码框',
    pwdGenLength: '长度',
    pwdGenUpper: '大写',
    pwdGenLower: '小写',
    pwdGenNum: '数字',
    pwdGenSym: '符号',
    auditSearchPlaceholder: '搜索操作人、凭据名、保险库、详情...',
    allActions: '全部动作',
    action_view: '查看明文',
    action_copy: '复制密钥',
    action_totp: '获取 2FA',
    action_create: '新增凭据',
    action_update: '更新凭据',
    action_delete: '删除凭据',
    action_member_change: '权限变更',
    action_vault_create: '创建保险库',
    action_vault_update: '更新保险库',
    action_vault_delete: '删除保险库',
    noAuditLogs: '暂无审计记录',
    auditNoPerm: '仅全局管理员或保险库管理员可查看审计日志',
    auditColTime: '时间',
    auditColActor: '操作人',
    auditColAction: '动作',
    auditColTarget: '保险库 / 凭据',
    auditColDetail: '详情',
    vaultsManageTitle: '多保险库与分权隔离',
    newVaultBtn: '新建保险库',
    vaultNameLabel: '保险库名称',
    vaultDescLabel: '说明',
    vaultColorLabel: '标识色',
    membersTitle: '成员与部门授权',
    addUsersBtn: '添加成员',
    addDeptBtn: '添加部门',
    pickRoleLabel: '授权角色',
    deptSelectPlaceholder: '选择组织部门...',
    noMembersYet: '暂未配置特定成员或部门（全局管理员始终拥有全部管理权限）',
    memberTypeUser: '成员',
    memberTypeDept: '部门',
    securityStatusTitle: '加密与到期预警通道',
    encryptionReady: 'AES-256-GCM 服务端加密已启用',
    keySourceEnv: '主密钥来源：环境变量 VAULT_MASTER_KEY',
    keySourceFile: '主密钥来源：本地持久化密钥文件 (.master.key)',
    botReady: '「密钥保险箱」机器人提醒通道已就绪',
    botPending: '机器人将在管理员操作后自动初始化',
    testNotifyBtn: '发送测试提醒',
    testNotifySent: '已向您发送测试预警卡片',
    testNotifyFailed: '当前环境未连接机器人通知通道',
    expiringBadgeSummary: '当前待关注到期凭据：{n} 条',
    itemCreated: '凭据已加密保存',
    itemUpdated: '凭据已更新',
    itemDeleted: '凭据已删除',
    vaultCreated: '保险库已创建',
    vaultDeleted: '保险库已删除',
    memberSaved: '权限配置已更新',
    memberRemoved: '已移除授权',
  },
  en: {
    appTitle: 'Secret Vault',
    tabCredentials: 'Credentials',
    tabAudit: 'Audit Logs',
    tabSettings: 'Vaults & Settings',
    newCredential: 'New Credential',
    newCredentialShort: 'New',
    allVaults: 'All Vaults',
    filterAll: 'All',
    filterTotp: 'With 2FA',
    filterExpiring: 'Expiring / Expired',
    allTypes: 'All Types',
    type_login: 'Login / Account',
    type_api_key: 'API Key / Token',
    type_server: 'Server / Database',
    type_ssl_cert: 'SSL Cert / Key',
    type_secure_note: 'Secure Note',
    role_viewer: 'Viewer',
    role_editor: 'Editor',
    role_admin: 'Admin',
    strength_none: 'None',
    strength_weak: 'Weak',
    strength_fair: 'Fair',
    strength_good: 'Good',
    strength_strong: 'Strong',
    expiryExpired: 'Expired {days}d ago',
    expirySoon: 'Expires in {days}d',
    expiryOk: 'Valid ({date})',
    expiryNone: 'No expiry',
    searchPlaceholder: 'Search title, username, host, tags...',
    colTitle: 'Credential',
    colVault: 'Vault',
    colAccount: 'Username / Host',
    colSecurity: '2FA / Strength',
    colExpiry: 'Rotation',
    colActions: 'Actions',
    emptyCredentials: 'No matching credentials',
    emptyCredentialsHint: 'Switch vault filter or create a new credential',
    noVaultAccess: 'No vault access granted yet',
    noVaultAccessHint: 'Ask a vault administrator to grant access to you or your department',
    loading: 'Loading...',
    copied: 'Copied to clipboard (audit logged)',
    copiedPlain: 'Copied to clipboard',
    revealSecret: 'Reveal',
    hideSecret: 'Hide',
    copySecret: 'Copy',
    fetchTotp: 'Get 2FA Code',
    totpLiveTitle: 'Shared 2FA Authenticator (RFC 6238)',
    totpSecondsLeft: 'Refreshes in {s}s',
    totpHint: 'Every code read or copy is logged in the audit trail',
    auditHint: 'Secrets stay masked by default; revealing or copying is logged immutably',
    openUrl: 'Open URL',
    createRotationTask: 'Create Rotation Task',
    rotationTaskStandalone: 'Open inside your workspace to create a rotation task',
    edit: 'Edit',
    delete: 'Delete',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving...',
    create: 'Create',
    creating: 'Creating...',
    confirmDeleteItemTitle: 'Delete Credential',
    confirmDeleteItemBody: 'Permanently delete "{title}"? This action cannot be undone and will be audited.',
    confirmDeleteVaultTitle: 'Delete Vault',
    confirmDeleteVaultBody: 'Delete vault "{name}" and all credentials inside? This cannot be undone.',
    confirmRemoveMemberTitle: 'Remove Access',
    confirmRemoveMemberBody: 'Remove "{name}" from this vault?',
    fieldVault: 'Vault',
    fieldType: 'Type',
    fieldTitle: 'Title',
    fieldTitlePlaceholder: 'e.g. Cloud Prod Root, Official WeChat Account',
    fieldUsername: 'Username / Account',
    fieldUrl: 'Login URL',
    fieldHost: 'Host / Endpoint',
    fieldPort: 'Port',
    fieldPassword: 'Password',
    fieldApiKey: 'API Key / Token',
    fieldTotp: 'TOTP 2FA Secret (Base32 or otpauth://totp/...)',
    fieldTotpPlaceholder: 'Paste Base32 secret or otpauth://totp/... URI',
    fieldPrivateKey: 'Private Key (SSH / TLS)',
    fieldCertificate: 'Certificate (PEM)',
    fieldPassphrase: 'Key Passphrase',
    fieldNotes: 'Secure Notes (Encrypted)',
    fieldTags: 'Tags (comma-separated)',
    fieldExpiresAt: 'Expiry / Rotation Date',
    fieldRemindDays: 'Remind Days Before',
    leaveBlankKeep: 'Leave blank to keep existing encrypted value',
    pwdGenTitle: 'Password Generator',
    pwdGenBtn: 'Generate',
    pwdGenApply: 'Use Password',
    pwdGenLength: 'Length',
    pwdGenUpper: 'A-Z',
    pwdGenLower: 'a-z',
    pwdGenNum: '0-9',
    pwdGenSym: '!@#',
    auditSearchPlaceholder: 'Search actor, credential, vault, detail...',
    allActions: 'All Actions',
    action_view: 'Reveal',
    action_copy: 'Copy',
    action_totp: '2FA Code',
    action_create: 'Create',
    action_update: 'Update',
    action_delete: 'Delete',
    action_member_change: 'Permission',
    action_vault_create: 'New Vault',
    action_vault_update: 'Edit Vault',
    action_vault_delete: 'Del Vault',
    noAuditLogs: 'No audit logs yet',
    auditNoPerm: 'Only global or vault administrators can view audit logs',
    auditColTime: 'Time',
    auditColActor: 'Actor',
    auditColAction: 'Action',
    auditColTarget: 'Vault / Credential',
    auditColDetail: 'Detail',
    vaultsManageTitle: 'Vaults & Access Control',
    newVaultBtn: 'New Vault',
    vaultNameLabel: 'Vault Name',
    vaultDescLabel: 'Description',
    vaultColorLabel: 'Accent Color',
    membersTitle: 'Users & Departments',
    addUsersBtn: 'Add Users',
    addDeptBtn: 'Add Department',
    pickRoleLabel: 'Role',
    deptSelectPlaceholder: 'Select department...',
    noMembersYet: 'No explicit members or departments yet (global admins always have admin access)',
    memberTypeUser: 'User',
    memberTypeDept: 'Dept',
    securityStatusTitle: 'Encryption & Rotation Alerts',
    encryptionReady: 'Server-side AES-256-GCM encryption active',
    keySourceEnv: 'Master key: VAULT_MASTER_KEY env var',
    keySourceFile: 'Master key: persisted local key file (.master.key)',
    botReady: 'Vault bot alert channel is ready',
    botPending: 'Bot initializes automatically on admin activity',
    testNotifyBtn: 'Send Test Alert',
    testNotifySent: 'Test expiry alert card sent to you',
    testNotifyFailed: 'Bot alert channel unavailable in standalone mode',
    expiringBadgeSummary: 'Expiring / expired credentials: {n}',
    itemCreated: 'Credential encrypted and saved',
    itemUpdated: 'Credential updated',
    itemDeleted: 'Credential deleted',
    vaultCreated: 'Vault created',
    vaultDeleted: 'Vault deleted',
    memberSaved: 'Access updated',
    memberRemoved: 'Access removed',
  },
}

let currentLocale: Locale = 'zh'
const listeners = new Set<(l: Locale) => void>()

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  if (lower.startsWith('zh')) return 'zh'
  return 'en'
}

export function setAppLocale(next: Locale): void {
  if (currentLocale === next) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

interface LocaleContextValue {
  locale: Locale
  t: (key: string, vars?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (k) => k,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLoc] = useState<Locale>('zh')

  useEffect(() => {
    const qp = new URLSearchParams(window.location.search).get('lang')
    const initial = qp
      ? normalizeLocale(qp)
      : normalizeLocale(navigator.language)
    currentLocale = initial
    setLoc(initial)

    const onChange = (next: Locale) => setLoc(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  return (
    <LocaleContext.Provider
      value={{
        locale,
        t: (key, vars) => {
          let msg = MESSAGES[locale][key] ?? MESSAGES.zh[key] ?? key
          if (vars) {
            for (const [k, v] of Object.entries(vars)) {
              msg = msg.replaceAll(`{${k}}`, String(v))
            }
          }
          return msg
        },
      }}
    >
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
