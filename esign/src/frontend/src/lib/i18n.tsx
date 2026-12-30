import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const zh = {
  appTitle: '电子签约',
  tabInbox: '待我签',
  tabSent: '我发起的',
  tabTemplates: '模板库',
  tabArchive: '归档验真',
  newEnvelope: '发起签约',
  uploadTemplate: '上传模板',
  batchSend: 'CSV 批发',
  manageSeals: '印章与密钥',
  searchPlaceholder: '搜索标题、信封编号或验证码…',
  statusAll: '全部状态',
  statusDraft: '草稿',
  statusSent: '待签署',
  statusInProgress: '签署中',
  statusSynthesizing: '合成中',
  statusCompleted: '已完成',
  statusDeclined: '已拒签',
  statusExpired: '已过期',
  statusVoided: '已撤回',
  roleSigner: '签署人',
  roleCC: '抄送人',
  stepLabel: '第 {n} 步',
  authInternal: '工作台身份',
  authPasscode: '口令核验',
  authOtp: '验证码核验',
  kpiPendingMySign: '待我签署',
  kpiPendingSeals: '待批用印',
  kpiSentActive: '进行中',
  kpiCompleted: '已完成',
  kpiRate: '完成率',
  signNow: '立即签署',
  viewDetail: '查看详情',
  remind: '催签',
  void: '撤回',
  reinvite: '重邀/延期',
  createTask: '转跟进任务',
  shareLink: '外签链接',
  downloadSigned: '下载成品 PDF',
  downloadCert: '审计证书',
  downloadZip: '证据包 ZIP',
  openVerifyPage: '独立验真页',
  emptyInbox: '暂无待您签署或抄送的文件',
  emptySent: '您尚未发起任何签约信封',
  emptyTemplates: '暂无 PDF 签约模板，点击上方上传模板开始制模',
  emptyArchive: '暂无已完结或已终止的归档记录',
  designTemplate: '字段制模',
  useTemplate: '用此发起',
  newVersion: '新建版本',
  validateTemplate: '发前校验',
  disableTemplate: '停用',
  enableTemplate: '启用',
  trustDigestOk: 'SHA-256 摘要一致',
  trustDigestBad: 'SHA-256 摘要不匹配',
  trustOrgSigOk: '组织 Ed25519 签名有效',
  trustOrgSigBad: '组织签名无效',
  trustCaUnknown: '商业 CA 证书信任未知（自托管组织密钥）',
  trustChainOk: '哈希审计链完整',
  trustChainBad: '审计链校验异常',
  verifyDropTitle: '拖入或选择待验真 PDF 文件',
  verifyDropDesc: '仅返回摘要与组织签名校验结果，绝不向公开页面暴露原件或成品文件',
  verifyCodeLabel: '验证编号（可选）',
  verifyNow: '立即验真',
  verifySuccess: '验真通过：文件未被篡改',
  verifyFailed: '验真未通过：文件已被篡改或无匹配记录',
  consentLabel: '我已阅读全文并明示同意使用电子记录及电子签名签署本文件',
  jumpNextRequired: '跳至下一必填',
  saveDraft: '暂存进度',
  submitSign: '确认提交签署',
  declineSign: '拒签',
  declineReasonPrompt: '请输入拒签原因（必填）',
  voidReasonPrompt: '撤回后所有未签署外签链接将立即失效，确认撤回？',
  cancel: '取消',
  confirm: '确认',
  save: '保存',
  close: '关闭',
  back: '返回',
  loading: '加载中…',
  copy: '复制',
  copied: '已复制',
  keyWarningBanner: '当前未启用组织 Ed25519 签名密钥，完结合成将被严格拒绝。请管理员在「印章与密钥」中启用或轮换密钥。',
  standaloneHint: '独立预览模式：可直接使用公开验真或通过外签邀请链接签署。',
  embedReadOnlyNotice: '嵌入模式仅提供文档预览与进度查看，签署操作请在新窗口打开可信页面完成。',
  openTopToSign: '前往可信页面签署',
  fieldSignature: '签名',
  fieldName: '姓名',
  fieldDate: '日期',
  fieldText: '文本',
  fieldCheckbox: '复选框',
  fieldSeal: '印章',
  sealPending: '待保管人审批',
  sealApproved: '已按摘要授权',
  sealRejected: '已驳回',
  requestSealGrant: '申请用印授权',
  approveSeal: '批准用印',
  rejectSeal: '驳回',
}

const en: Record<keyof typeof zh, string> = {
  appTitle: 'E-Sign',
  tabInbox: 'To Sign',
  tabSent: 'Sent',
  tabTemplates: 'Templates',
  tabArchive: 'Archive & Verify',
  newEnvelope: 'New Envelope',
  uploadTemplate: 'Upload Template',
  batchSend: 'CSV Batch',
  manageSeals: 'Seals & Keys',
  searchPlaceholder: 'Search title, envelope no., or verify code…',
  statusAll: 'All Statuses',
  statusDraft: 'Draft',
  statusSent: 'Sent',
  statusInProgress: 'In Progress',
  statusSynthesizing: 'Synthesizing',
  statusCompleted: 'Completed',
  statusDeclined: 'Declined',
  statusExpired: 'Expired',
  statusVoided: 'Voided',
  roleSigner: 'Signer',
  roleCC: 'CC',
  stepLabel: 'Step {n}',
  authInternal: 'Workspace Identity',
  authPasscode: 'Passcode Gate',
  authOtp: 'OTP Verification',
  kpiPendingMySign: 'Action Required',
  kpiPendingSeals: 'Seal Approvals',
  kpiSentActive: 'In Progress',
  kpiCompleted: 'Completed',
  kpiRate: 'Completion Rate',
  signNow: 'Sign Now',
  viewDetail: 'Details',
  remind: 'Remind',
  void: 'Void',
  reinvite: 'Re-invite',
  createTask: 'Create Task',
  shareLink: 'Invite Link',
  downloadSigned: 'Signed PDF',
  downloadCert: 'Audit Certificate',
  downloadZip: 'Evidence ZIP',
  openVerifyPage: 'Verify Page',
  emptyInbox: 'No documents waiting for your signature or CC',
  emptySent: 'You have not sent any envelopes yet',
  emptyTemplates: 'No PDF templates yet. Upload a PDF to design fields.',
  emptyArchive: 'No completed or terminated envelopes archived yet',
  designTemplate: 'Design Fields',
  useTemplate: 'Send Envelope',
  newVersion: 'New Version',
  validateTemplate: 'Validate',
  disableTemplate: 'Disable',
  enableTemplate: 'Enable',
  trustDigestOk: 'SHA-256 Digest Matches',
  trustDigestBad: 'SHA-256 Digest Mismatch',
  trustOrgSigOk: 'Org Ed25519 Signature Valid',
  trustOrgSigBad: 'Org Signature Invalid',
  trustCaUnknown: 'Commercial CA Trust: Unknown (Self-hosted org key)',
  trustChainOk: 'Audit Hash Chain Intact',
  trustChainBad: 'Audit Hash Chain Error',
  verifyDropTitle: 'Drop or select a PDF to verify',
  verifyDropDesc: 'Returns cryptographic verification results only; never exposes original documents',
  verifyCodeLabel: 'Verification Code (Optional)',
  verifyNow: 'Verify Now',
  verifySuccess: 'Verified: Document Integrity Confirmed',
  verifyFailed: 'Verification Failed: Tampered or No Matching Record',
  consentLabel: 'I have reviewed this document and explicitly consent to sign electronically',
  jumpNextRequired: 'Next Required',
  saveDraft: 'Save Draft',
  submitSign: 'Complete Signing',
  declineSign: 'Decline',
  declineReasonPrompt: 'Please enter the reason for declining (required)',
  voidReasonPrompt: 'Voiding immediately invalidates all pending external invite links. Continue?',
  cancel: 'Cancel',
  confirm: 'Confirm',
  save: 'Save',
  close: 'Close',
  back: 'Back',
  loading: 'Loading…',
  copy: 'Copy',
  copied: 'Copied',
  keyWarningBanner: 'No active organization Ed25519 signing key is enabled. Envelope finalization will be rejected until an administrator enables or rotates a key in Seals & Keys.',
  standaloneHint: 'Standalone mode: use public verification or open an external invitation link to sign.',
  embedReadOnlyNotice: 'Embed mode shows document preview and progress only. Open the trusted page to sign.',
  openTopToSign: 'Open Trusted Signing Page',
  fieldSignature: 'Signature',
  fieldName: 'Name',
  fieldDate: 'Date',
  fieldText: 'Text',
  fieldCheckbox: 'Checkbox',
  fieldSeal: 'Seal',
  sealPending: 'Pending Custodian',
  sealApproved: 'Digest Authorized',
  sealRejected: 'Rejected',
  requestSealGrant: 'Request Seal Approval',
  approveSeal: 'Approve Seal',
  rejectSeal: 'Reject',
}

export type MessageKey = keyof typeof zh

const bundles: Record<Locale, Record<MessageKey, string>> = { zh, en }

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

const listeners = new Set<(loc: Locale) => void>()

export function setAppLocale(loc: Locale): void {
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

interface I18nCtx {
  locale: Locale
  t: (key: MessageKey, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nCtx>({
  locale: currentLocale,
  t: (k) => zh[k],
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const fn = (loc: Locale) => setLocale(loc)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const t = (key: MessageKey, vars?: Record<string, string | number>) => {
    let text = bundles[locale][key] ?? zh[key] ?? key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(`{${k}}`, String(v))
      }
    }
    return text
  }

  return (
    <I18nContext.Provider value={{ locale, t }}>{children}</I18nContext.Provider>
  )
}

export function useI18n(): I18nCtx {
  return useContext(I18nContext)
}
