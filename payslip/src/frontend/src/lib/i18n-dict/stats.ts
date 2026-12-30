import type { Dict } from './index'

// 统计看板（stats-dashboard.tsx）。前缀 stats.*；公共词条复用 common.*。
export const stats: Dict = {
  // 看板标题/描述
  'stats.title': { zh: '统计看板', en: 'Statistics dashboard' },
  'stats.description': {
    zh: '按月查看发放汇总、明细分布与环比，并导出报表。',
    en: 'View monthly payout summaries, item breakdowns and month-over-month change, and export reports.',
  },

  // 空状态
  'stats.empty.title': { zh: '暂无已发放数据', en: 'No issued payslips yet' },
  'stats.empty.hint': {
    zh: '发放工资条后，这里会显示月度统计。',
    en: 'Once payslips are issued, monthly statistics will appear here.',
  },

  // 环比徽章
  'stats.noDelta': { zh: '— 无环比', en: '— no prior month' },
  'stats.flat': { zh: '持平', en: 'Flat' },

  // 预警横幅
  'stats.breach.title': { zh: '人力成本预警', en: 'Labor cost alert' },
  'stats.breach.total': {
    zh: '当月应发合计 {amount} 已超上限{limit}',
    en: 'This month’s gross total {amount} exceeds the cap{limit}',
  },
  'stats.breach.perPerson': {
    zh: '{name} 实发 {amount} 超单人上限',
    en: '{name}’s net pay {amount} exceeds the per-person cap',
  },

  // KPI 卡片
  'stats.kpi.headcount': { zh: '发放人数', en: 'Headcount' },
  'stats.kpi.headcountValue': { zh: '{n} 人', en: '{n}' },
  'stats.kpi.headcountValueDelta': {
    zh: '{n} 人（{delta}）',
    en: '{n} ({delta})',
  },
  'stats.kpi.count': { zh: '工资条数', en: 'Payslips' },
  'stats.kpi.countValue': { zh: '{n} 条', en: '{n}' },
  'stats.kpi.gross': { zh: '应发合计', en: 'Gross total' },
  'stats.kpi.deduction': { zh: '扣除合计', en: 'Total deductions' },
  'stats.kpi.net': { zh: '实发合计', en: 'Net total' },
  'stats.kpi.avgNet': { zh: '人均实发', en: 'Avg. net per person' },

  // 环比对象
  'stats.comparedTo': { zh: '环比对象：{period}', en: 'Compared to: {period}' },

  // 明细项分布
  'stats.items.title': { zh: '明细项分布', en: 'Item breakdown' },
  'stats.items.empty': { zh: '无明细项。', en: 'No items.' },
  'stats.items.earning': { zh: '收', en: '+' },
  'stats.items.deduction': { zh: '扣', en: '−' },

  // 导出按钮
  'stats.export.month': { zh: '整月工资条 PDF', en: 'Monthly payslips PDF' },
  'stats.export.monthBusy': { zh: '生成中…', en: 'Generating…' },
  'stats.export.monthOk': {
    zh: '整月工资条 PDF 已生成',
    en: 'Monthly payslips PDF generated',
  },
  'stats.export.bank': { zh: '银行报盘 CSV', en: 'Bank payout CSV' },
  'stats.export.bankBusy': { zh: '导出中…', en: 'Exporting…' },
  'stats.export.bankOk': {
    zh: '银行报盘 CSV 已导出',
    en: 'Bank payout CSV exported',
  },
  'stats.export.bankEmpty': {
    zh: '当月没有已发放工资条',
    en: 'No issued payslips this month',
  },
  'stats.export.voucher': { zh: '发薪凭证 PDF', en: 'Payout voucher PDF' },
  'stats.export.voucherBusy': { zh: '生成中…', en: 'Generating…' },
  'stats.export.voucherOk': {
    zh: '发薪凭证 PDF 已生成',
    en: 'Payout voucher PDF generated',
  },

  // 导出失败
  'stats.export.failTitle': { zh: '导出失败', en: 'Export failed' },
  'stats.export.failRetry': { zh: '请稍后重试', en: 'Please try again later' },
}
