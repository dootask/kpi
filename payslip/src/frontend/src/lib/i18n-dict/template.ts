import type { Dict } from './index'

// 工资项模板管理 + 发放通知模板编辑/预览。
export const template: Dict = {
  // ---- 工资项模板管理（template-manager.tsx）----
  'template.modalTitle': { zh: '工资项模板', en: 'Salary item templates' },
  'template.modalDesc': {
    zh: '管理可一键套用到发放表单的工资项模板。',
    en: 'Manage salary item templates you can apply to the issue form in one click.',
  },
  'template.editTitle': { zh: '编辑模板', en: 'Edit template' },
  'template.createTitle': { zh: '新增模板', en: 'New template' },
  'template.editorDesc': {
    zh: '预设的明细行；金额可留空，套用时再逐行填写。',
    en: 'Preset line items; amounts can be left blank and filled in per row when applied.',
  },
  'template.add': { zh: '新增模板', en: 'New template' },
  'template.empty': { zh: '暂无模板', en: 'No templates yet' },
  'template.emptyHint': {
    zh: '点击「新增模板」创建第一个。',
    en: 'Click "New template" to create your first one.',
  },
  'template.colName': { zh: '模板名', en: 'Template name' },
  'template.colItems': { zh: '明细', en: 'Items' },
  'template.colActions': { zh: '操作', en: 'Actions' },
  'template.itemCount': { zh: '{n} 项', en: '{n} items' },
  'template.loadFailed': { zh: '加载模板失败', en: 'Failed to load templates' },
  'template.retryLater': { zh: '请稍后重试', en: 'Please try again later' },
  'template.deleteTitle': { zh: '删除模板', en: 'Delete template' },
  'template.deleteConfirm': {
    zh: '确定删除模板「{name}」吗？',
    en: 'Delete template "{name}"?',
  },
  'template.deleted': { zh: '已删除', en: 'Deleted' },
  'template.deleteFailed': { zh: '删除失败', en: 'Failed to delete' },
  'template.saved': { zh: '模板已保存', en: 'Template saved' },
  'template.saveFailed': { zh: '保存失败', en: 'Failed to save' },

  // 编辑器表单
  'template.nameLabel': { zh: '模板名', en: 'Template name' },
  'template.namePlaceholder': { zh: '如 标准月薪', en: 'e.g. Standard monthly salary' },
  'template.itemsLabel': { zh: '明细项', en: 'Line items' },
  'template.itemsAmountHint': { zh: '（金额可留空）', en: '(amount optional)' },
  'template.itemLabelPlaceholder': {
    zh: '项目名（如 基本工资）',
    en: 'Item name (e.g. Base salary)',
  },
  'template.amountPlaceholder': { zh: '金额(元)', en: 'Amount (CNY)' },
  'template.typeEarning': { zh: '收入', en: 'Earning' },
  'template.typeDeduction': { zh: '扣除', en: 'Deduction' },
  'template.addItem': { zh: '添加明细', en: 'Add item' },
  'template.removeItemAria': { zh: '删除明细', en: 'Remove item' },

  // 默认明细名（新建模板的初始示例行）
  'template.defaultBaseSalary': { zh: '基本工资', en: 'Base salary' },
  'template.defaultIncomeTax': { zh: '个人所得税', en: 'Individual income tax' },

  // zod 校验
  'template.errNameRequired': { zh: '请填写模板名', en: 'Template name is required' },
  'template.errLabelRequired': { zh: '请填写项目名', en: 'Item name is required' },
  'template.errAmountFormat': {
    zh: '金额需为最多两位小数的数字',
    en: 'Amount must be a number with up to two decimals',
  },
  'template.errItemsMin': { zh: '至少添加一条明细', en: 'Add at least one line item' },

  // ---- 发放通知模板（notify-template.tsx）----
  'template.notifyTitle': { zh: '发放通知模板', en: 'Issue notification template' },
  'template.notifyDesc': {
    zh: '工资条发放/重发时私信给员工的文案。支持下方变量占位，发送时自动替换。',
    en: 'The message sent privately to employees when a payslip is issued or re-sent. Supports the placeholders below, replaced automatically when sent.',
  },
  'template.notifyLoadFailed': { zh: '加载模板失败', en: 'Failed to load template' },
  'template.placeholderInsertHint': {
    zh: '{label}（点击插入）',
    en: '{label} (click to insert)',
  },
  'template.tplLabel': { zh: '模板', en: 'Template' },
  'template.previewLabel': { zh: '预览（样例数据）', en: 'Preview (sample data)' },
  'template.restoreDefault': { zh: '恢复默认', en: 'Restore default' },
  'template.notifySaved': { zh: '通知模板已保存', en: 'Notification template saved' },
  'template.notifySaveFailed': { zh: '保存失败', en: 'Failed to save' },

  // 预览样例值
  'template.sampleNickname': { zh: '张三', en: 'John Doe' },
  'template.sampleRemark': { zh: '示例备注', en: 'Sample remark' },
  'template.previewEntry': {
    zh: '\n\n👉 [点此查看工资条](/apps/payslip)',
    en: '\n\n👉 [View your payslip](/apps/payslip)',
  },

  // ---- 通知模板中心：多类型 + 三选一（中文/英文/自定义）----
  'template.notifyCenterDesc': {
    zh: '为每类机器人通知选择「中文 / 英文」系统模板，或自定义文案。系统模板随版本更新；自定义为固定快照。',
    en: 'For each notification type, pick the built-in Chinese/English template or write a custom one. Built-in templates update with new versions; custom ones are fixed snapshots.',
  },
  'template.typeListLabel': { zh: '通知类型', en: 'Notification type' },
  'template.mode.zh': { zh: '中文', en: 'Chinese' },
  'template.mode.en': { zh: '英文', en: 'English' },
  'template.mode.custom': { zh: '自定义', en: 'Custom' },
  'template.mode.systemHint': {
    zh: '系统内置模板，随版本更新，不可编辑。',
    en: 'Built-in template, updates with new versions, not editable.',
  },
  'template.mode.customHint': {
    zh: '自定义文案（固定快照，不随版本更新）。可用下方变量，发送时自动替换。',
    en: 'Custom content (fixed snapshot). Use the variables below; they are replaced when sent.',
  },
  'template.customizeFrom': {
    zh: '基于当前系统模板修改',
    en: 'Start from the current built-in template',
  },
  'template.audience.employee': { zh: '发送对象：员工', en: 'Recipient: employee' },
  'template.audience.admins': { zh: '发送对象：管理员', en: 'Recipient: admins' },
  'template.mixedLangNote': {
    zh: '提示：受平台限制（拿不到接收者语言），同一类通知只能用一种语言发给全部接收者。',
    en: 'Note: due to platform limits (recipient language is unavailable), each notification type is sent in a single language to all recipients.',
  },
  'template.sampleMessage': {
    zh: '我的个税扣除好像算多了',
    en: 'My income tax deduction looks too high',
  },
  'template.sampleReply': {
    zh: '已核对，下月一并更正',
    en: 'Checked — will be corrected next month',
  },
}
