import type { Dict } from './index'

// 主页（routes/index.tsx）文案。前缀 index.*；公共词条复用 common.*/status.*。
export const index: Dict = {
  // 页头
  'index.greeting': { zh: '你好，{name}', en: 'Hi, {name}' },
  'index.viewMode': { zh: '查看视角', en: 'View as' },
  'index.viewAdmin': { zh: '管理', en: 'Admin' },
  'index.viewEmployee': { zh: '员工', en: 'Employee' },
  'index.guest': { zh: '访客（独立模式）', en: 'Guest (standalone)' },

  // 页头操作按钮
  'index.cert': { zh: '薪资证明', en: 'Salary certificate' },
  'index.dashboard': { zh: '看板', en: 'Dashboard' },
  'index.unviewed': { zh: '未查看', en: 'Unviewed' },
  'index.notifyFailed': { zh: '通知失败', en: 'Notify failures' },
  'index.disputes': { zh: '异议', en: 'Disputes' },
  'index.auditLog': { zh: '操作记录', en: 'Audit log' },
  'index.backup': { zh: '数据备份', en: 'Backup' },
  'index.help': { zh: '帮助', en: 'Help' },
  'index.scheduled': { zh: '定时发送', en: 'Scheduled sends' },
  'index.batches': { zh: '发放批次', en: 'Issue batches' },
  'index.templates': { zh: '工资模板', en: 'Salary templates' },
  'index.notifyTemplate': { zh: '通知模板', en: 'Notify template' },
  'index.viewPassword': { zh: '查看密码', en: 'View password' },
  'index.dashboardSettings': { zh: '看板设置', en: 'Dashboard settings' },
  'index.batchIssue': { zh: '批量发放', en: 'Batch issue' },
  'index.issuePayslip': { zh: '发放工资条', en: 'Issue payslip' },
  'index.more': { zh: '更多', en: 'More' },
  'index.groupFrequent': { zh: '常用', en: 'Frequent' },
  'index.groupRecords': { zh: '记录', en: 'Records' },
  'index.groupSettings': { zh: '设置', en: 'Settings' },
  'index.groupOther': { zh: '其他', en: 'Other' },

  // 成本预警横幅
  'index.costAlertTitle': { zh: '人力成本预警（{n} 个月份超阈值）', en: 'Labor cost alert ({n} month(s) over threshold)' },
  'index.costGrossBreach': { zh: '应发合计 {amount} 超总成本上限', en: 'Gross total {amount} exceeds total cost cap' },
  'index.costPerPersonBreach': { zh: '{n} 人超单人实发上限', en: '{n} employee(s) over per-person net cap' },
  'index.openDashboardDetail': { zh: '打开看板查看明细', en: 'Open dashboard for details' },
  'index.costBreachTitle': { zh: '人力成本超阈值', en: 'Labor cost over threshold' },
  'index.costBreachTriggered': { zh: '{period} 触发预警', en: '{period} triggered an alert' },

  // 加载/错误
  'index.loadFailed': { zh: '加载失败', en: 'Failed to load' },

  // 筛选条
  'index.allPeriods': { zh: '全部月份', en: 'All months' },
  'index.clearPeriod': { zh: '清除月份筛选', en: 'Clear month filter' },
  'index.allStatus': { zh: '全部状态', en: 'All statuses' },
  'index.searchPlaceholder': { zh: '搜索员工 ID 或姓名', en: 'Search employee ID or name' },

  // 空状态
  'index.emptyFilteredTitle': { zh: '没有符合条件的工资条', en: 'No matching payslips' },
  'index.emptyTitle': { zh: '暂无工资条', en: 'No payslips yet' },
  'index.emptyFilteredHint': { zh: '调整月份 / 状态 / 搜索条件后重试。', en: 'Adjust the month / status / search filters and try again.' },
  'index.emptyAdminHint': { zh: '点击右上角「发放工资条」为员工录入。', en: 'Click "Issue payslip" at the top right to add records for employees.' },
  'index.emptyEmployeeHint': { zh: '管理员发放后将在此显示。', en: 'Records will appear here once an admin issues them.' },

  // 分页
  'index.pageSummary': { zh: '共 {total} 条 · 第 {page} / {totalPages} 页', en: '{total} items · Page {page} / {totalPages}' },
  'index.prevPage': { zh: '上一页', en: 'Previous' },
  'index.nextPage': { zh: '下一页', en: 'Next' },

  // 卡片状态徽章
  'index.viewed': { zh: '已查看', en: 'Viewed' },
  'index.notViewed': { zh: '未查看', en: 'Not viewed' },
  'index.acked': { zh: '已签收', en: 'Acknowledged' },

  // 卡片视角切换
  'index.backToAdminView': { zh: '返回管理视角', en: 'Back to admin view' },
  'index.viewAsEmployee': { zh: '以员工视角查看', en: 'View as employee' },

  // 工资项类型
  'index.itemEarning': { zh: '收入', en: 'Earning' },
  'index.itemDeduction': { zh: '扣除', en: 'Deduction' },
  'index.remarkLabel': { zh: '备注：{text}', en: 'Remark: {text}' },

  // 导出
  'index.exportPdf': { zh: '导出 PDF', en: 'Export PDF' },
  'index.exportGenerating': { zh: '生成中…', en: 'Generating…' },
  'index.printPreparing': { zh: '准备中…', en: 'Preparing…' },
  'index.exportFailed': { zh: '导出失败', en: 'Export failed' },
  'index.printFailed': { zh: '打印失败', en: 'Print failed' },
  'index.tryAgainLater': { zh: '请稍后重试', en: 'Please try again later' },

  // 签收区（管理员视角）
  'index.ackedByEmployeeAt': { zh: '员工已于 {time} 签收', en: 'Employee acknowledged at {time}' },
  'index.viewSignature': { zh: '查看签名', en: 'View signature' },
  'index.feedbackLabel': { zh: '反馈：{text}', en: 'Feedback: {text}' },
  'index.notAckedYet': { zh: '员工尚未签收', en: 'Employee has not acknowledged yet' },

  // 签收区（员工视角）
  'index.ackedBySelfAt': { zh: '你已于 {time} 签收', en: 'You acknowledged at {time}' },
  'index.yourFeedbackLabel': { zh: '你的反馈：{text}', en: 'Your feedback: {text}' },
  'index.ackPrompt': { zh: '确认已收到本月工资条后，请手写签名签收。', en: 'After confirming receipt of this month’s payslip, please sign to acknowledge.' },
  'index.ackButton': { zh: '确认签收', en: 'Acknowledge' },
  'index.disputePrompt': { zh: '对金额有疑问（如个税/社保算错）？', en: 'Have questions about the amount (e.g. tax / insurance miscalculated)?' },
  'index.disputeButton': { zh: '提异议', en: 'Raise dispute' },

  // 催办
  'index.remindSent': { zh: '提醒已发送', en: 'Reminder sent' },
  'index.remindNotDelivered': { zh: '提醒未送达（请检查机器人配置）', en: 'Reminder not delivered (check bot configuration)' },
  'index.remindFailed': { zh: '催办失败', en: 'Reminder failed' },

  // 状态变更与二次确认
  'index.needConfirm': { zh: '需要确认', en: 'Confirmation required' },
  'index.opFailed': { zh: '操作失败', en: 'Operation failed' },
  'index.issuedNow': { zh: '已立即发放', en: 'Issued immediately' },
  'index.issuedOk': { zh: '已发放', en: 'Issued' },
  'index.scheduledCanceled': { zh: '已取消定时', en: 'Schedule canceled' },
  'index.revokedOk': { zh: '已撤回', en: 'Revoked' },
  'index.toDraftOk': { zh: '已转为草稿', en: 'Reverted to draft' },
  'index.revokeTitle': { zh: '撤回工资条', en: 'Revoke payslip' },
  'index.revokeConfirm': {
    zh: '确定撤回「{employee}」的「{period}」工资条吗？\n撤回后员工将无法继续查看该条工资条，如需重新展示可再次发放。',
    en: 'Revoke the {period} payslip for "{employee}"?\nOnce revoked, the employee can no longer view it until you reissue it.',
  },
  'index.revokeConfirmAcked': {
    zh: '确定撤回「{employee}」的「{period}」工资条吗？\n该员工已完成签收，撤回后该工资条仍将对其隐藏，如需重新展示可再次发放。',
    en: 'Revoke the {period} payslip for "{employee}"?\nThe employee has already acknowledged it; once revoked, it will still be hidden until reissued.',
  },
  'index.toDraftTitle': { zh: '转为草稿', en: 'Revert to draft' },
  'index.toDraftConfirm': {
    zh: '确定将「{employee}」的「{period}」工资条转为草稿吗？\n转为草稿后员工将无法查看，需重新发放才会再次生效。',
    en: 'Revert the {period} payslip for "{employee}" to draft?\nThe employee will no longer be able to view it until reissued.',
  },
  'index.cancelScheduleTitle': { zh: '取消定时发放', en: 'Cancel scheduled issuance' },
  'index.cancelScheduleConfirm': {
    zh: '确定取消「{employee}」的「{period}」定时发放吗？\n取消后将转为草稿，不再按原定时间自动发放。',
    en: 'Cancel the scheduled {period} payslip for "{employee}"?\nIt will revert to draft and will not be issued automatically.',
  },

  // 删除
  'index.deleteTitle': { zh: '删除工资条', en: 'Delete payslip' },
  'index.deleteConfirm': {
    zh: '确定删除「{employee}」的「{period}」工资条吗？\n删除后数据无法恢复。',
    en: 'Delete the {period} payslip for "{employee}"?\nThis action cannot be undone.',
  },
  'index.deleted': { zh: '已删除', en: 'Deleted' },
  'index.deleteFailed': { zh: '删除失败', en: 'Delete failed' },

  // 管理菜单
  'index.reissue': { zh: '重新发放', en: 'Reissue' },
  'index.issueNow': { zh: '立即发放', en: 'Issue now' },
  'index.issue': { zh: '发放', en: 'Issue' },
  'index.cancelSchedule': { zh: '取消定时', en: 'Cancel schedule' },
  'index.revoke': { zh: '撤回', en: 'Revoke' },
  'index.toDraft': { zh: '转为草稿', en: 'Revert to draft' },
  'index.remindUnviewed': { zh: '催办（未查看）', en: 'Remind (unviewed)' },
  'index.noteNotify': { zh: '备注 / 通知', en: 'Note / notify' },
  'index.moreActions': { zh: '更多操作', en: 'More actions' },
}
