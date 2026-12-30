import type { Dict } from './index'

// 列表/弹层区域：定时发放、未查看催办、通知失败重发、备注弹窗、响应式弹窗外壳。
export const lists: Dict = {
  // 通用（本区域）
  'lists.loadFailed': { zh: '加载失败', en: 'Failed to load' },
  'lists.retryLater': { zh: '请稍后重试', en: 'Please try again later' },
  'lists.month': { zh: '月份', en: 'Month' },
  'lists.notifyCol': { zh: '通知', en: 'Notification' },
  'lists.action': { zh: '操作', en: 'Action' },

  // 通知状态
  'lists.notifyStatus.sent': { zh: '已通知', en: 'Notified' },
  'lists.notifyStatus.failed': { zh: '发送失败', en: 'Send failed' },
  'lists.notifyStatus.none': { zh: '未通知', en: 'Not notified' },

  // 定时发放
  'lists.scheduled.title': { zh: '定时发放', en: 'Scheduled issuance' },
  'lists.scheduled.desc': {
    zh: '到点自动发放并通知员工；也可在此立即发放或取消。',
    en: 'Issued and notified automatically when due; you can also issue immediately or cancel here.',
  },
  'lists.scheduled.empty': {
    zh: '没有定时发放的工资条',
    en: 'No scheduled payslips',
  },
  'lists.scheduled.emptyHint': {
    zh: '在「发放工资条」或「批量发放」里填写定时发放时间即可创建。',
    en: 'Set a scheduled time in "Issue payslip" or "Batch issuance" to create one.',
  },
  'lists.scheduled.count': {
    zh: '共 {n} 条待发放',
    en: '{n} pending issuance',
  },
  'lists.scheduled.issueTime': { zh: '发放时间', en: 'Issue time' },
  'lists.scheduled.issueNow': { zh: '立即发放', en: 'Issue now' },
  'lists.scheduled.issuedNow': { zh: '已立即发放', en: 'Issued immediately' },
  'lists.scheduled.cancelled': { zh: '已取消定时', en: 'Schedule cancelled' },
  'lists.scheduled.confirmTitle': {
    zh: '取消定时发放',
    en: 'Cancel scheduled issuance',
  },
  'lists.scheduled.confirmContent': {
    zh: '确定取消「{employee}」的「{period}」定时发放吗？\n取消后将转为草稿，不再自动发放。',
    en: 'Cancel the scheduled "{period}" payslip for "{employee}"?\nIt will revert to draft and no longer be issued automatically.',
  },
  'lists.scheduled.actionFailed': { zh: '操作失败', en: 'Operation failed' },

  // 未查看催办
  'lists.unviewed.title': { zh: '未查看清单', en: 'Unviewed list' },
  'lists.unviewed.desc': {
    zh: '已发放但员工尚未查看的工资条；可逐条或一键催办。',
    en: 'Payslips issued but not yet viewed by employees; remind one by one or all at once.',
  },
  'lists.unviewed.empty': {
    zh: '没有未查看的工资条',
    en: 'No unviewed payslips',
  },
  'lists.unviewed.emptyHint': {
    zh: '所有已发放工资条都已被员工查看。',
    en: 'All issued payslips have been viewed by employees.',
  },
  'lists.unviewed.count': { zh: '共 {n} 条未查看', en: '{n} unviewed' },
  'lists.unviewed.remindAll': { zh: '一键催办', en: 'Remind all' },
  'lists.unviewed.remindingAll': { zh: '催办中…', en: 'Reminding…' },
  'lists.unviewed.remind': { zh: '催办', en: 'Remind' },
  'lists.unviewed.sending': { zh: '发送中…', en: 'Sending…' },
  'lists.unviewed.remindSent': { zh: '提醒已发送', en: 'Reminder sent' },
  'lists.unviewed.remindUndelivered': {
    zh: '提醒未送达（请检查机器人配置）',
    en: 'Reminder not delivered (check bot configuration)',
  },
  'lists.unviewed.remindFailed': { zh: '催办失败', en: 'Reminder failed' },
  'lists.unviewed.remindAllDone': {
    zh: '已催办 {total} 人，送达 {sent} 条',
    en: 'Reminded {total}, delivered {sent}',
  },

  // 通知失败重发
  'lists.notifyFailed.title': { zh: '通知失败', en: 'Notification failures' },
  'lists.notifyFailed.desc': {
    zh: '已发放但通知发送失败的工资条；可逐条或一键重发（送达后自动移出清单）。',
    en: 'Payslips issued but whose notifications failed; resend one by one or all at once (removed once delivered).',
  },
  'lists.notifyFailed.empty': {
    zh: '没有通知失败的工资条',
    en: 'No failed notifications',
  },
  'lists.notifyFailed.emptyHint': {
    zh: '所有已发放工资条的通知均已送达。',
    en: 'Notifications for all issued payslips have been delivered.',
  },
  'lists.notifyFailed.count': {
    zh: '共 {n} 条通知失败',
    en: '{n} failed notifications',
  },
  'lists.notifyFailed.resendAll': { zh: '一键重发', en: 'Resend all' },
  'lists.notifyFailed.resendingAll': { zh: '重发中…', en: 'Resending…' },
  'lists.notifyFailed.resend': { zh: '重发', en: 'Resend' },
  'lists.notifyFailed.resending': { zh: '重发中…', en: 'Resending…' },
  'lists.notifyFailed.resent': { zh: '通知已重发', en: 'Notification resent' },
  'lists.notifyFailed.resendUndelivered': {
    zh: '重发仍未送达（请检查机器人配置）',
    en: 'Resend still not delivered (check bot configuration)',
  },
  'lists.notifyFailed.resendFailed': { zh: '重发失败', en: 'Resend failed' },
  'lists.notifyFailed.resendAllDone': {
    zh: '已重发 {total} 条，送达 {sent} 条',
    en: 'Resent {total}, delivered {sent}',
  },

  // 备注弹窗
  'lists.note.title': { zh: '追加备注', en: 'Append remark' },
  'lists.note.desc': {
    zh: '为「{period}」工资条追加备注，可选择同时通知员工。',
    en: 'Append a remark to the "{period}" payslip, optionally notifying the employee.',
  },
  'lists.note.existing': { zh: '现有备注：', en: 'Existing remark: ' },
  'lists.note.placeholder': {
    zh: '输入要追加的备注…',
    en: 'Enter the remark to append…',
  },
  'lists.note.notify': {
    zh: '通知员工（机器人私信）',
    en: 'Notify employee (bot direct message)',
  },
  'lists.note.required': { zh: '请填写备注内容', en: 'Please enter a remark' },
  'lists.note.saved': { zh: '备注已保存', en: 'Remark saved' },
  'lists.note.savedNotified': {
    zh: '备注已保存并通知员工',
    en: 'Remark saved and employee notified',
  },
  'lists.note.savedNotifyFailed': {
    zh: '备注已保存（通知未送达，请检查机器人配置）',
    en: 'Remark saved (notification not delivered, check bot configuration)',
  },
  'lists.note.saveFailed': { zh: '保存失败', en: 'Save failed' },
}
