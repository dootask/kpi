import type { Dict } from './index'

// 查看密码门 / 查看密码设置 / 看板与导出（成本阈值、企业抬头）设置文案。
export const viewpw: Dict = {
  // 通用
  'viewpw.retryLater': { zh: '请稍后重试', en: 'Please try again later' },

  // 查看密码门（员工解锁）
  'viewpw.gate.title': { zh: '工资条已加密', en: 'Payslip is encrypted' },
  'viewpw.gate.desc': {
    zh: '请输入查看密码以显示金额明细。',
    en: 'Enter the view password to show the amount details.',
  },
  'viewpw.gate.placeholder': { zh: '查看密码', en: 'View password' },
  'viewpw.gate.unlock': { zh: '解锁', en: 'Unlock' },
  'viewpw.gate.checking': { zh: '校验中…', en: 'Verifying…' },
  'viewpw.gate.wrongTitle': { zh: '密码不正确', en: 'Incorrect password' },
  'viewpw.gate.wrongContent': {
    zh: '请重新输入查看密码',
    en: 'Please re-enter the view password',
  },
  'viewpw.gate.verifyFailTitle': { zh: '校验失败', en: 'Verification failed' },
  'viewpw.gate.lockedTitle': { zh: '尝试次数过多，已暂时锁定', en: 'Too many attempts — temporarily locked' },
  'viewpw.gate.lockedCountdown': {
    zh: '请等待 {time} 后再试',
    en: 'Please try again in {time}',
  },

  // 查看密码设置（管理员）
  'viewpw.modal.title': { zh: '查看密码', en: 'View password' },
  'viewpw.modal.desc': {
    zh: '设置全局查看密码后，员工首次查看工资条金额需先输入密码。密码以哈希存储，不可找回，忘记请直接重置。',
    en: 'After setting a global view password, employees must enter it before viewing payslip amounts for the first time. The password is stored as a hash and cannot be recovered—if forgotten, simply reset it.',
  },
  'viewpw.modal.tooShort': { zh: '密码至少 4 位', en: 'Password must be at least 4 characters' },
  'viewpw.modal.mismatch': {
    zh: '两次输入的密码不一致',
    en: 'The two passwords do not match',
  },
  'viewpw.modal.resetDone': { zh: '查看密码已重置', en: 'View password has been reset' },
  'viewpw.modal.enableDone': { zh: '查看密码已启用', en: 'View password has been enabled' },
  'viewpw.modal.saveFailTitle': { zh: '保存失败', en: 'Save failed' },
  'viewpw.modal.disableTitle': { zh: '停用查看密码', en: 'Disable view password' },
  'viewpw.modal.disableContent': {
    zh: '停用后所有员工无需密码即可查看工资条金额，确定吗？',
    en: 'After disabling, all employees can view payslip amounts without a password. Continue?',
  },
  'viewpw.modal.resetTitle': { zh: '重置查看密码', en: 'Reset view password' },
  'viewpw.modal.resetContent': {
    zh: '重置后原查看密码将立即失效，员工需使用新密码才能解锁查看工资条金额，确定重置吗？',
    en: 'After resetting, the previous password will stop working and employees must use the new password to view payslip amounts. Continue?',
  },
  'viewpw.modal.disableDone': { zh: '已停用查看密码', en: 'View password has been disabled' },
  'viewpw.modal.opFailTitle': { zh: '操作失败', en: 'Operation failed' },
  'viewpw.modal.statusLabel': { zh: '当前状态：', en: 'Current status: ' },
  'viewpw.modal.enabled': { zh: '已启用', en: 'Enabled' },
  'viewpw.modal.disabled': { zh: '未启用', en: 'Disabled' },
  'viewpw.modal.newPassword': { zh: '设置新密码', en: 'Set new password' },
  'viewpw.modal.password': { zh: '查看密码', en: 'View password' },
  'viewpw.modal.minPlaceholder': { zh: '至少 4 位', en: 'At least 4 characters' },
  'viewpw.modal.confirmPassword': { zh: '确认密码', en: 'Confirm password' },
  'viewpw.modal.confirmPlaceholder': { zh: '再次输入', en: 'Enter again' },
  'viewpw.modal.disableBtn': { zh: '停用密码', en: 'Disable password' },
  'viewpw.modal.resetBtn': { zh: '重置密码', en: 'Reset password' },
  'viewpw.modal.enableBtn': { zh: '启用密码', en: 'Enable password' },

  // 看板与导出设置（成本阈值 / 企业抬头）
  'viewpw.cost.title': { zh: '看板与导出设置', en: 'Dashboard & export settings' },
  'viewpw.cost.desc': {
    zh: '设置人力成本预警阈值与企业抬头。阈值留空表示不启用该项预警。',
    en: 'Set labor-cost alert thresholds and the company header. Leave a threshold empty to disable that alert.',
  },
  'viewpw.cost.totalInvalid': {
    zh: '月总成本上限无效',
    en: 'Invalid monthly total cost limit',
  },
  'viewpw.cost.perPersonInvalid': {
    zh: '单人实发上限无效',
    en: 'Invalid per-person net pay limit',
  },
  'viewpw.cost.savedDone': { zh: '已保存', en: 'Saved' },
  'viewpw.cost.saveFailTitle': { zh: '保存失败', en: 'Save failed' },
  'viewpw.cost.totalLabel': { zh: '月总成本上限（元）', en: 'Monthly total cost limit (CNY)' },
  'viewpw.cost.totalPlaceholder': {
    zh: '留空=不预警，按当月应发合计判断',
    en: 'Empty = no alert; judged by the month’s gross total',
  },
  'viewpw.cost.totalHint': {
    zh: '口径：当月「应发合计」超过此值即预警。',
    en: 'Rule: alerts when the month’s gross total exceeds this value.',
  },
  'viewpw.cost.perPersonLabel': {
    zh: '单人月实发上限（元）',
    en: 'Per-person monthly net pay limit (CNY)',
  },
  'viewpw.cost.perPersonPlaceholder': {
    zh: '留空=不预警，按单人当月实发合计判断',
    en: 'Empty = no alert; judged by a single person’s net pay for the month',
  },
  'viewpw.cost.companyLabel': { zh: '企业抬头', en: 'Company header' },
  'viewpw.cost.companyPlaceholder': {
    zh: '用于发薪凭证 / 薪资证明，留空显示占位',
    en: 'Used on pay vouchers / salary certificates; placeholder shown if empty',
  },
}
