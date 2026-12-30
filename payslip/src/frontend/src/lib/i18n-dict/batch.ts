import type { Dict } from './index'

// 批量发放（batch-modal）与批次列表（batch-list）的文案。
export const batch: Dict = {
  // ---- 批量发放弹层 ----
  'batch.modal.title': { zh: '批量发放工资条', en: 'Issue payslips in bulk' },
  'batch.modal.desc': {
    zh: '导入 Excel/CSV 或选择员工凑齐多行，校验无误后保存草稿或发放。',
    en: 'Import Excel/CSV or pick employees to gather rows, then save as draft or issue after validation.',
  },
  'batch.disclaimer': {
    zh: '表格内金额需自行算好后填写：本插件仅用于工资条发放 / 展示 / 签收，',
    en: 'Amounts in the table must be calculated by you beforehand: this plugin only handles issuing / displaying / acknowledging payslips,',
  },
  'batch.disclaimer.bold': {
    zh: '不代算个税、社保及累计预扣',
    en: 'it does not compute income tax, social insurance or cumulative withholding',
  },
  'batch.disclaimer.tail': { zh: '。', en: '.' },

  // 工具条
  'batch.defaultMonth': { zh: '默认月份', en: 'Default month' },
  'batch.scheduleTime': {
    zh: '定时发放时间（选填）· 按你当前时区（{tz}）',
    en: 'Scheduled time (optional) · in your time zone ({tz})',
  },
  'batch.applyTemplate': { zh: '套用模板', en: 'Apply template' },
  'batch.selectTemplate': { zh: '选择模板', en: 'Select template' },
  'batch.selectEmployees': { zh: '选择员工', en: 'Pick employees' },
  'batch.importFile': { zh: '导入文件', en: 'Import file' },
  'batch.downloadTemplate': { zh: '下载导入模板', en: 'Download import template' },
  'batch.willIssueAt': {
    zh: '将于本地时间 {time} 发放',
    en: 'Will be issued at local time {time}',
  },

  // 默认列
  'batch.col.baseSalary': { zh: '基本工资', en: 'Base salary' },
  'batch.col.incomeTax': { zh: '个人所得税', en: 'Income tax' },

  // 独立模式提示
  'batch.standalonePrompt': {
    zh: '请在 DooTask 客户端内选择员工',
    en: 'Please select employees inside DooTask',
  },

  // 导入提示
  'batch.import.noRows': {
    zh: '未从文件中解析到数据行',
    en: 'No data rows were parsed from the file',
  },
  'batch.import.done': {
    zh: '已导入 {n} 行',
    en: 'Imported {n} row(s)',
  },
  'batch.import.parseFailTitle': { zh: '文件解析失败', en: 'Failed to parse file' },
  'batch.import.parseFailHint': {
    zh: '请确认文件为 .xlsx 或 .csv',
    en: 'Please ensure the file is .xlsx or .csv',
  },

  // 空状态
  'batch.empty.line1': {
    zh: '还没有数据。点「选择员工」手动添加，或「导入文件」上传 Excel/CSV。',
    en: 'No data yet. Click "Pick employees" to add manually, or "Import file" to upload Excel/CSV.',
  },
  'batch.empty.line2': {
    zh: '不确定列格式？先「下载导入模板」。',
    en: 'Unsure about the column format? Start with "Download import template".',
  },

  // 预览表表头
  'batch.col.validate': { zh: '校验', en: 'Validation' },
  'batch.tag.earning': { zh: '收', en: 'Earn' },
  'batch.tag.deduction': { zh: '扣', en: 'Ded' },

  // 行状态
  'batch.row.pending': { zh: '待校验', en: 'Pending' },
  'batch.row.valid': { zh: '有效', en: 'Valid' },
  'batch.row.deleteRow': { zh: '删除行', en: 'Delete row' },
  'batch.row.unspecified': { zh: '（未指定）', en: '(unspecified)' },

  // 汇总
  'batch.summary.total': { zh: '共 {n} 行', en: '{n} row(s)' },
  'batch.summary.valid': { zh: '有效 {n}', en: '{n} valid' },
  'batch.summary.error': { zh: '错误 {n}', en: '{n} error(s)' },

  // 校验消息
  'batch.err.amountInvalid': {
    zh: '「{label}」金额无效',
    en: 'Amount for "{label}" is invalid',
  },
  'batch.err.validateFailed': { zh: '校验失败', en: 'Validation failed' },
  'batch.toast.noRows': {
    zh: '请先导入文件或添加员工',
    en: 'Please import a file or add employees first',
  },
  'batch.validate.failTitle': { zh: '校验失败', en: 'Validation failed' },

  // 提交
  'batch.action.validate': { zh: '校验', en: 'Validate' },
  'batch.action.saveDraft': { zh: '保存草稿', en: 'Save draft' },
  'batch.action.savingDraft': { zh: '保存中…', en: 'Saving…' },
  'batch.action.scheduleIssue': { zh: '定时发放', en: 'Schedule issue' },
  'batch.action.scheduling': { zh: '设置中…', en: 'Scheduling…' },
  'batch.action.issue': { zh: '发放', en: 'Issue' },
  'batch.action.issuing': { zh: '发放中…', en: 'Issuing…' },

  'batch.schedule.invalid': {
    zh: '请选择晚于当前时间的定时发放时间',
    en: 'Please pick a scheduled time later than now',
  },
  'batch.commit.noValidRows': {
    zh: '没有可提交的有效行，请先修正标红的行',
    en: 'No valid rows to submit. Please fix the rows highlighted in red first',
  },
  'batch.commit.partialTitle': { zh: '部分行存在错误', en: 'Some rows have errors' },
  'batch.commit.partialContent': {
    zh: '有 {bad} 行无效将被跳过，仅提交 {ok} 行，是否继续？',
    en: '{bad} invalid row(s) will be skipped; only {ok} row(s) will be submitted. Continue?',
  },
  'batch.commit.costTitle': { zh: '超出成本阈值', en: 'Cost threshold exceeded' },
  'batch.commit.doneDraft': {
    zh: '已保存草稿 {n} 条',
    en: 'Saved {n} payslip(s) as draft',
  },
  'batch.commit.doneScheduled': {
    zh: '已设为定时发放 {n} 条',
    en: 'Scheduled {n} payslip(s) for issue',
  },
  'batch.commit.doneIssued': {
    zh: '已发放 {n} 条',
    en: 'Issued {n} payslip(s)',
  },
  'batch.commit.submitFailTitle': { zh: '提交失败', en: 'Submission failed' },

  'batch.loadFailed': { zh: '加载失败', en: 'Failed to load' },

  // ---- 批次列表 ----
  'batch.list.title': { zh: '批量发放记录', en: 'Bulk issue records' },
  'batch.list.desc': {
    zh: '历次批量发放批次，点开查看明细。',
    en: 'Past bulk-issue batches; click to view details.',
  },
  'batch.list.batchTitle': { zh: '{period} 批次', en: '{period} batch' },
  'batch.detail.desc': {
    zh: '该批次各行工资条的当前状态（撤回/删除会实时反映）。',
    en: 'Current status of each payslip in this batch (revoke/delete are reflected in real time).',
  },
  'batch.list.empty.title': { zh: '暂无批量发放记录', en: 'No bulk-issue records yet' },
  'batch.list.empty.hint': {
    zh: '在首页点「批量发放」导入或录入多名员工后，记录会出现在这里。',
    en: 'Records appear here after you import or enter multiple employees via "Issue in bulk" on the home page.',
  },

  // 列表表头
  'batch.list.col.intent': { zh: '意图', en: 'Intent' },
  'batch.list.col.rows': { zh: '行数', en: 'Rows' },
  'batch.list.col.distribution': { zh: '状态分布', en: 'Status breakdown' },
  'batch.list.col.time': { zh: '时间', en: 'Time' },
  'batch.list.col.status': { zh: '状态', en: 'Status' },

  // 意图徽章
  'batch.intent.issued': { zh: '发放', en: 'Issue' },
  'batch.intent.scheduled': { zh: '定时', en: 'Scheduled' },
  'batch.intent.draft': { zh: '草稿', en: 'Draft' },

  // 状态分布短语
  'batch.dist.issued': { zh: '已发 {n}', en: 'Issued {n}' },
  'batch.dist.scheduled': { zh: '定时 {n}', en: 'Scheduled {n}' },
  'batch.dist.draft': { zh: '草稿 {n}', en: 'Draft {n}' },
  'batch.dist.revoked': { zh: '撤回 {n}', en: 'Revoked {n}' },

  // 批次明细
  'batch.detail.empty.title': { zh: '该批次没有工资条', en: 'No payslips in this batch' },
  'batch.detail.empty.hint': {
    zh: '可能均已被删除或被后续操作改写到其他批次。',
    en: 'They may have all been deleted or moved to other batches by later operations.',
  },
  'batch.detail.activeCount': {
    zh: '{n} 条生效中（{dist}）',
    en: '{n} active ({dist})',
  },
  'batch.detail.noActive': {
    zh: '本批次没有生效中的工资条',
    en: 'No active payslips in this batch',
  },
  'batch.dist.issuedLong': { zh: '已发放 {n}', en: 'Issued {n}' },
  'batch.dist.scheduledLong': { zh: '定时 {n}', en: 'Scheduled {n}' },

  // 整批操作
  'batch.bulk.revoke': { zh: '整批撤回', en: 'Revoke all' },
  'batch.bulk.toDraft': { zh: '整批转草稿', en: 'Move all to draft' },
  'batch.bulk.delete': { zh: '删除批次', en: 'Delete batch' },
  'batch.bulk.verb.revoke': { zh: '撤回', en: 'revoke' },
  'batch.bulk.verb.toDraft': { zh: '转为草稿', en: 'move to draft' },
  'batch.bulk.confirmTitle': { zh: '整批{verb}', en: 'Bulk {verb}' },
  'batch.bulk.confirmContent': {
    zh: '将把本批次 {n} 条工资条（{dist}）整批{verb}。{ackNote}\n确定继续吗？',
    en: 'This will {verb} all {n} payslip(s) ({dist}) in this batch.{ackNote}\nContinue?',
  },
  'batch.bulk.ackNote': {
    zh: '\n其中 {n} 条员工已签收，撤回后将对其隐藏。',
    en: '\n{n} of them have been acknowledged by employees and will be hidden from them after revoke.',
  },
  'batch.bulk.done': { zh: '已{verb} {n} 条', en: '{verb} {n} payslip(s)' },
  'batch.bulk.failTitle': { zh: '操作失败', en: 'Operation failed' },

  // 删除批次
  'batch.delete.confirmTitle': { zh: '删除批次', en: 'Delete batch' },
  'batch.delete.confirmContent': {
    zh: '该批次仅含草稿，将删除批次记录及其 {n} 条草稿工资条，不可恢复。确定删除吗？',
    en: 'This batch contains only drafts. The batch record and its {n} draft payslip(s) will be deleted permanently. Delete?',
  },
  'batch.delete.done': { zh: '批次已删除', en: 'Batch deleted' },
  'batch.delete.failTitle': { zh: '删除失败', en: 'Delete failed' },

  // 明细表
  'batch.detail.col.ack': { zh: '签收', en: 'Acknowledgement' },
  'batch.ack.acked': { zh: '已签收', en: 'Acknowledged' },
  'batch.ack.unacked': { zh: '未签收', en: 'Not acknowledged' },
}
