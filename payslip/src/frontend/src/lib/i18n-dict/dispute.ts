import type { Dict } from './index'

// 异议（B4）：管理员异议清单 + 员工提交/查看异议。
export const dispute: Dict = {
  // 状态 / 过滤
  'dispute.status.open': { zh: '待处理', en: 'Pending' },
  'dispute.status.resolved': { zh: '已解决', en: 'Resolved' },

  // 管理员清单
  'dispute.admin.title': { zh: '员工异议', en: 'Employee disputes' },
  'dispute.admin.description': {
    zh: '员工对已发放工资条提出的疑问；回复并标记解决以形成闭环。',
    en: 'Questions raised by employees about issued payslips; reply and mark resolved to close the loop.',
  },
  'dispute.admin.empty.title': { zh: '没有异议', en: 'No disputes' },
  'dispute.admin.empty.openHint': {
    zh: '当前没有待处理的异议。',
    en: 'There are no pending disputes right now.',
  },
  'dispute.admin.empty.filterHint': {
    zh: '此筛选下暂无记录。',
    en: 'No records under this filter.',
  },
  'dispute.admin.repliedLabel': { zh: '已回复：', en: 'Reply: ' },
  'dispute.admin.replyPlaceholder': { zh: '输入回复内容…', en: 'Type your reply…' },
  'dispute.admin.replyEditPlaceholder': {
    zh: '补充/修改回复…',
    en: 'Add or edit your reply…',
  },
  'dispute.admin.reply': { zh: '回复', en: 'Reply' },
  'dispute.admin.replyAndResolve': {
    zh: '回复并标记解决',
    en: 'Reply and mark resolved',
  },
  'dispute.admin.needReply': { zh: '请填写回复内容', en: 'Please enter a reply' },
  'dispute.admin.repliedAndResolved': {
    zh: '已回复并标记解决',
    en: 'Replied and marked resolved',
  },
  'dispute.admin.replySaved': { zh: '回复已保存', en: 'Reply saved' },
  'dispute.admin.actionFailed': { zh: '操作失败', en: 'Operation failed' },

  // 通用
  'dispute.netLabel': { zh: '实发 {n}', en: 'Net {n}' },
  'dispute.loadFailed': { zh: '加载失败', en: 'Failed to load' },
  'dispute.tryAgainLater': { zh: '请稍后重试', en: 'Please try again later' },

  // 员工弹层
  'dispute.modal.title': { zh: '有疑问 / 提异议', en: 'Question / dispute' },
  'dispute.modal.description': {
    zh: '对「{period}」工资条有疑问？在此提交，管理员会回复处理。',
    en: 'Have a question about the “{period}” payslip? Submit it here and an admin will respond.',
  },
  'dispute.modal.placeholder': {
    zh: '例如：个税扣除金额与实际不符，请核对…',
    en: 'e.g. The tax deduction does not match the actual amount, please check…',
  },
  'dispute.modal.submit': { zh: '提交异议', en: 'Submit dispute' },
  'dispute.modal.needMessage': { zh: '请填写异议内容', en: 'Please describe your dispute' },
  'dispute.modal.submitted': {
    zh: '异议已提交，管理员处理后可在此查看回复',
    en: 'Dispute submitted. You can view the reply here once an admin handles it.',
  },
  'dispute.modal.submitFailed': { zh: '提交失败', en: 'Submission failed' },
  'dispute.modal.historyTitle': { zh: '我的异议记录', en: 'My disputes' },
  'dispute.modal.empty': {
    zh: '暂无异议记录。提交后会显示在这里。',
    en: 'No disputes yet. They will appear here after you submit.',
  },
  'dispute.modal.adminReplyLabel': { zh: '管理员回复：', en: 'Admin reply: ' },
}
