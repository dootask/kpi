import type { Dict } from './index'

// 公共词条：跨组件复用的按钮、状态、通用标签。其它区域可直接 t('common.xxx') / t('status.xxx')。
export const common: Dict = {
  // 应用 & 通用
  'common.appName': { zh: '工资条', en: 'Payslip' },
  'common.loading': { zh: '加载中…', en: 'Loading…' },
  'common.save': { zh: '保存', en: 'Save' },
  'common.saving': { zh: '保存中…', en: 'Saving…' },
  'common.cancel': { zh: '取消', en: 'Cancel' },
  'common.confirm': { zh: '确定', en: 'OK' },
  'common.submit': { zh: '提交', en: 'Submit' },
  'common.submitting': { zh: '提交中…', en: 'Submitting…' },
  'common.delete': { zh: '删除', en: 'Delete' },
  'common.deleting': { zh: '删除中…', en: 'Deleting…' },
  'common.edit': { zh: '编辑', en: 'Edit' },
  'common.close': { zh: '关闭', en: 'Close' },
  'common.back': { zh: '返回', en: 'Back' },
  'common.search': { zh: '搜索', en: 'Search' },
  'common.export': { zh: '导出', en: 'Export' },
  'common.print': { zh: '打印', en: 'Print' },
  'common.download': { zh: '下载', en: 'Download' },
  'common.all': { zh: '全部', en: 'All' },
  'common.optional': { zh: '选填', en: 'Optional' },
  'common.required': { zh: '必填', en: 'Required' },
  'common.yes': { zh: '是', en: 'Yes' },
  'common.no': { zh: '否', en: 'No' },
  'common.retry': { zh: '重试', en: 'Retry' },
  'common.refresh': { zh: '刷新', en: 'Refresh' },
  'common.success': { zh: '成功', en: 'Success' },
  'common.failed': { zh: '失败', en: 'Failed' },
  'common.processing': { zh: '处理中…', en: 'Processing…' },
  'common.none': { zh: '无', en: 'None' },
  'common.dash': { zh: '—', en: '—' },
  'common.notify': { zh: '通知员工', en: 'Notify employee' },
  'common.copy': { zh: '复制', en: 'Copy' },
  'common.copied': { zh: '已复制', en: 'Copied' },
  'common.unknownError': { zh: '操作失败', en: 'Operation failed' },
  'common.networkError': { zh: '网络错误，请稍后重试', en: 'Network error, please try again later' },

  // 工资条状态徽章
  'status.draft': { zh: '草稿', en: 'Draft' },
  'status.scheduled': { zh: '定时', en: 'Scheduled' },
  'status.issued': { zh: '已发放', en: 'Issued' },
  'status.revoked': { zh: '已撤回', en: 'Revoked' },

  // 金额/汇总通用标签
  'common.gross': { zh: '应发合计', en: 'Gross total' },
  'common.deduction': { zh: '扣除合计', en: 'Total deductions' },
  'common.net': { zh: '实发', en: 'Net pay' },
  'common.period': { zh: '工资月份', en: 'Pay period' },
  'common.remark': { zh: '备注', en: 'Remark' },
  'common.employee': { zh: '员工', en: 'Employee' },
}
