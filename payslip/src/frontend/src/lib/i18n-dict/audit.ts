import type { Dict } from './index'

// 审计日志（操作记录）查看器文案。action 代码本身是内部标识，保留不译；此处仅译展示名。
export const audit: Dict = {
  // 弹窗
  'audit.title': { zh: '操作记录', en: 'Activity log' },
  'audit.description': {
    zh: '工资条相关管理操作的审计留痕（仅管理员可见，倒序）。',
    en: 'Audit trail of payslip management operations (admin only, newest first).',
  },
  'audit.loadFailed': { zh: '加载失败', en: 'Failed to load' },
  'audit.empty': { zh: '暂无操作记录', en: 'No activity yet' },
  'audit.emptyHint': {
    zh: '管理操作发生后会在此留痕。',
    en: 'Management operations will be recorded here.',
  },

  // 分页
  'audit.range': { zh: '{from}–{to} / 共 {total} 条', en: '{from}–{to} of {total}' },
  'audit.prev': { zh: '上一页', en: 'Previous' },
  'audit.next': { zh: '下一页', en: 'Next' },

  // 动作展示名（key 为内部 action 代码，仅 zh/en 展示文案）
  'audit.action.payslip.issue': { zh: '发放工资条', en: 'Issued payslip' },
  'audit.action.payslip.draft': { zh: '存为草稿', en: 'Saved as draft' },
  'audit.action.payslip.schedule': { zh: '设置定时发放', en: 'Scheduled issue' },
  'audit.action.payslip.revoke': { zh: '撤回工资条', en: 'Revoked payslip' },
  'audit.action.payslip.delete': { zh: '删除工资条', en: 'Deleted payslip' },
  'audit.action.payslip.note': { zh: '修改备注', en: 'Edited remark' },
  'audit.action.payslip.ack-archive': { zh: '归档签收凭证', en: 'Archived acknowledgement' },
  'audit.action.cost.override': { zh: '确认超阈值发放', en: 'Confirmed over-threshold issue' },
  'audit.action.cost.block': { zh: '定时超阈值被拦截', en: 'Scheduled issue blocked (over threshold)' },
  'audit.action.batch.commit': { zh: '批量发放', en: 'Batch issued' },
  'audit.action.batch.revoke': { zh: '整批撤回', en: 'Revoked batch' },
  'audit.action.batch.draft': { zh: '整批转草稿', en: 'Batch to draft' },
  'audit.action.batch.delete': { zh: '删除批次', en: 'Deleted batch' },
  'audit.action.payslip.renotify': { zh: '重发通知', en: 'Resent notification' },
  'audit.action.dispute.open': { zh: '提交异议', en: 'Raised dispute' },
  'audit.action.dispute.reply': { zh: '回复异议', en: 'Replied to dispute' },
  'audit.action.dispute.resolve': { zh: '标记异议解决', en: 'Resolved dispute' },
  'audit.action.template.create': { zh: '新建模板', en: 'Created template' },
  'audit.action.template.update': { zh: '修改模板', en: 'Edited template' },
  'audit.action.template.delete': { zh: '删除模板', en: 'Deleted template' },
  'audit.action.settings.cost': { zh: '修改成本设置', en: 'Edited cost settings' },
  'audit.action.settings.notify-template': { zh: '修改通知模板', en: 'Edited notification template' },
  'audit.action.settings.view-password': { zh: '查看密码设置', en: 'Edited view password' },
  'audit.action.backup.create': { zh: '生成备份', en: 'Created backup' },
  'audit.action.backup.restore': { zh: '还原备份', en: 'Restored backup' },
  'audit.action.backup.delete': { zh: '删除备份', en: 'Deleted backup' },

  // 目标类型展示名（key 为内部 targetType）
  'audit.target.payslip': { zh: '工资条', en: 'Payslip' },
  'audit.target.batch': { zh: '批次', en: 'Batch' },
  'audit.target.template': { zh: '模板', en: 'Template' },
  'audit.target.settings': { zh: '设置', en: 'Settings' },
  'audit.target.dispute': { zh: '异议', en: 'Dispute' },
  'audit.target.backup': { zh: '备份', en: 'Backup' },

  // detail 摘要字段
  'audit.detail.net': { zh: '实发 {amount}', en: 'Net {amount}' },
  'audit.detail.via.scheduled': { zh: '定时自动', en: 'Auto-scheduled' },
  'audit.detail.via.manual': { zh: '手动', en: 'Manual' },
  'audit.detail.committed': { zh: '成功 {n} 行', en: '{n} succeeded' },
  'audit.detail.committedWithFailed': {
    zh: '成功 {n} 行，失败 {failed}',
    en: '{n} succeeded, {failed} failed',
  },
}
