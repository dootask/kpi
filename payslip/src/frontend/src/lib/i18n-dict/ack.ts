import type { Dict } from './index'

// 签收 / 手写签名 / 签名查看 / 水印 / 薪资证明 区域文案。
export const ack: Dict = {
  // 通用
  'ack.retryLater': { zh: '请稍后重试', en: 'Please try again later' },
  'ack.loadFailed': { zh: '加载失败', en: 'Failed to load' },

  // 签收弹层（ack-modal）
  'ack.modal.title': { zh: '确认签收', en: 'Confirm receipt' },
  'ack.modal.desc': {
    zh: '请手写签名确认已收到「{period}」工资条，可一并留下反馈意见。',
    en: 'Please sign by hand to confirm receipt of the payslip for {period}. You may also leave feedback.',
  },
  'ack.modal.signatureLabel': { zh: '手写签名', en: 'Handwritten signature' },
  'ack.modal.feedbackLabel': { zh: '反馈意见（选填）', en: 'Feedback (optional)' },
  'ack.modal.feedbackPlaceholder': {
    zh: '对本月工资条如有疑问或意见，可在此填写…',
    en: 'If you have any questions or comments about this payslip, write them here…',
  },
  'ack.modal.signFirst': { zh: '请先手写签名后再确认签收', en: 'Please sign by hand before confirming receipt' },
  'ack.modal.acked': { zh: '已签收', en: 'Receipt confirmed' },
  'ack.modal.ackFailed': { zh: '签收失败', en: 'Failed to confirm receipt' },
  'ack.modal.confirm': { zh: '确认签收', en: 'Confirm receipt' },

  // 手写签名板（signature-pad）
  'ack.pad.placeholder': { zh: '在此手写签名', en: 'Sign here' },
  'ack.pad.clear': { zh: '清除重写', en: 'Clear' },

  // 签名查看（signature-view）
  'ack.view.title': { zh: '手写签名', en: 'Handwritten signature' },
  'ack.view.desc': { zh: '员工签收时留下的手写签名。', en: 'The handwritten signature left by the employee upon receipt.' },
  'ack.view.empty': { zh: '该工资条没有签名', en: 'This payslip has no signature' },

  // 薪资证明（salary-cert）
  'ack.cert.title': { zh: '开具薪资证明', en: 'Issue salary certificate' },
  'ack.cert.desc': {
    zh: '基于已发放工资条生成薪资证明 PDF（含企业抬头与盖章位占位）。',
    en: 'Generate a salary certificate PDF from issued payslips (with company letterhead and a placeholder for the stamp).',
  },
  'ack.cert.selectEmployee': { zh: '选择员工', en: 'Select employee' },
  'ack.cert.noIssued': { zh: '暂无已发放工资条。', en: 'No issued payslips yet.' },
  'ack.cert.employeeLabel': { zh: '员工：', en: 'Employee: ' },
  'ack.cert.recentMonths': {
    zh: '取最近 {months} 个月（{from} 至 {to}）',
    en: 'Most recent {months} month(s) ({from} – {to})',
  },
  'ack.cert.avgNet': { zh: '月平均实发：', en: 'Average monthly net pay: ' },
  'ack.cert.noLetterhead': {
    zh: '未设置企业抬头，将显示占位「【公司名称】」。可在「看板设置」中配置。',
    en: 'No company letterhead set; the placeholder "[Company name]" will be shown. You can configure it in Board settings.',
  },
  'ack.cert.noRecordsTitle': { zh: '无可用记录', en: 'No records available' },
  'ack.cert.noRecordsContent': {
    zh: '该员工暂无已发放工资条，无法开具薪资证明。',
    en: 'This employee has no issued payslips, so a salary certificate cannot be issued.',
  },
  'ack.cert.generated': { zh: '薪资证明 PDF 已生成', en: 'Salary certificate PDF generated' },
  'ack.cert.generateFailed': { zh: '生成失败', en: 'Failed to generate' },
  'ack.cert.generate': { zh: '生成 PDF', en: 'Generate PDF' },
  'ack.cert.generating': { zh: '生成中…', en: 'Generating…' },
}
