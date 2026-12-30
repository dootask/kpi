import type { Dict } from './index'

// 工资条录入/编辑表单（payslip-form.tsx）。前缀 form.。
export const payslipForm: Dict = {
  // 弹层标题/描述
  'form.title.edit': { zh: '编辑工资条', en: 'Edit payslip' },
  'form.title.create': { zh: '发放工资条', en: 'Issue payslip' },
  'form.desc.edit': {
    zh: '修改后可保存草稿或重新发放；相同员工 + 月份将覆盖原记录。',
    en: 'After editing you can save as draft or re-issue; the same employee + month will overwrite the existing record.',
  },
  'form.desc.create': {
    zh: '为员工录入某月工资明细，相同员工 + 月份将覆盖原记录。',
    en: 'Enter an employee’s pay details for a month; the same employee + month will overwrite the existing record.',
  },

  // B1 免责声明
  'form.disclaimer.prefix': {
    zh: '金额需自行算好后录入：本插件仅用于工资条发放 / 展示 / 签收，',
    en: 'Amounts must be calculated by you before entry: this plugin only handles payslip issuance / display / acknowledgement, ',
  },
  'form.disclaimer.bold': {
    zh: '不代算个税、社保及累计预扣',
    en: 'it does not compute income tax, social insurance or cumulative withholding',
  },
  'form.disclaimer.suffix': { zh: '。', en: '.' },

  // 字段
  'form.field.period': { zh: '月份', en: 'Month' },
  'form.field.choose': { zh: '选择员工', en: 'Select employee' },
  'form.field.remark': { zh: '备注（可选）', en: 'Remark (optional)' },

  // 明细区
  'form.items.title': { zh: '明细项', en: 'Line items' },
  'form.items.applyTemplate': { zh: '套用模板', en: 'Apply template' },
  'form.items.labelPlaceholder': {
    zh: '项目名（如 基本工资）',
    en: 'Item name (e.g. Base salary)',
  },
  'form.items.amountPlaceholder': { zh: '金额(元)', en: 'Amount' },
  'form.items.earning': { zh: '收入', en: 'Earning' },
  'form.items.deduction': { zh: '扣除', en: 'Deduction' },
  'form.items.delete': { zh: '删除明细', en: 'Remove item' },
  'form.items.add': { zh: '添加明细', en: 'Add item' },

  // 默认明细项名（新建表单初始两行）
  'form.preset.baseSalary': { zh: '基本工资', en: 'Base salary' },
  'form.preset.incomeTax': { zh: '个人所得税', en: 'Income tax' },

  // 定时发放
  'form.schedule.label': { zh: '定时发放时间（选填）', en: 'Scheduled time (optional)' },
  'form.schedule.tz': {
    zh: '时间按你当前时区（{tz}）。填写后点「定时发放」，到时间自动发放并通知员工；留空则用「保存草稿 / 发放」。',
    en: 'Time uses your current time zone ({tz}). After filling it in, click “Schedule” and it will be issued automatically at that time and notify the employee; leave blank to use “Save draft / Issue”.',
  },
  'form.schedule.echoPrefix': { zh: '将于本地时间 ', en: 'Will be issued at local time ' },
  'form.schedule.echoSuffix': { zh: ' 发放。', en: '.' },
  'form.schedule.tooEarly': {
    zh: '请选择晚于当前时间的定时发放时间',
    en: 'Please choose a scheduled time later than now',
  },

  // 合计预览
  'form.totals.gross': { zh: '应发', en: 'Gross' },
  'form.totals.deduction': { zh: '扣除', en: 'Deductions' },
  'form.totals.net': { zh: '实发', en: 'Net' },

  // 提交按钮
  'form.action.saveDraft': { zh: '保存草稿', en: 'Save draft' },
  'form.action.savingDraft': { zh: '保存中…', en: 'Saving…' },
  'form.action.schedule': { zh: '定时发放', en: 'Schedule' },
  'form.action.scheduling': { zh: '设置中…', en: 'Scheduling…' },
  'form.action.issue': { zh: '发放', en: 'Issue' },
  'form.action.reissue': { zh: '重新发放', en: 'Re-issue' },
  'form.action.issuing': { zh: '发放中…', en: 'Issuing…' },

  // 独立模式
  'form.standalone.prompt': {
    zh: '请在 DooTask 客户端内选择员工',
    en: 'Please select an employee inside DooTask',
  },

  // 成本阈值确认
  'form.cost.title': { zh: '超出成本阈值', en: 'Cost threshold exceeded' },

  // toast / 错误
  'form.toast.draftSaved': { zh: '草稿已保存', en: 'Draft saved' },
  'form.toast.scheduled': { zh: '已设为定时发放', en: 'Scheduled for issuance' },
  'form.toast.issued': { zh: '工资条已发放', en: 'Payslip issued' },
  'form.error.saveTitle': { zh: '保存失败', en: 'Save failed' },
  'form.error.retry': { zh: '请稍后重试', en: 'Please try again later' },

  // zod 校验
  'form.zod.itemLabel': { zh: '请填写项目名', en: 'Please enter an item name' },
  'form.zod.amountRequired': { zh: '请输入金额', en: 'Please enter an amount' },
  'form.zod.amountFormat': {
    zh: '金额需为最多两位小数的数字',
    en: 'Amount must be a number with up to two decimals',
  },
  'form.zod.employee': { zh: '请选择员工', en: 'Please select an employee' },
  'form.zod.period': { zh: '月份格式应为 YYYY-MM', en: 'Month format must be YYYY-MM' },
  'form.zod.itemsMin': { zh: '至少录入一条明细', en: 'Enter at least one line item' },
}
