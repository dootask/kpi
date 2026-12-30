// CSV 公式注入防护（B6）。
// 银行报盘 / 导入模板等 CSV 给财务用 Excel/WPS/Numbers 打开时，若某单元格文本以
// = + - @ Tab(\t) CR(\r) 开头，电子表格会把它当公式执行（存储型公式注入，可外泄数据 / 触发命令）。
// 约定：导出侧对文本单元格统一前置单引号转义（Excel 视为纯文本、原样显示）；
//       导入侧对落库文本（姓名/备注）做清洗，避免脏数据入库后再从导出流出。
// HTML 导出侧已由 export-doc.ts 的 esc() 处理，这里只管 CSV 文本侧。

// 触发公式解析的首字符集合。
const CSV_INJECTION_LEADING = /^[=+\-@\t\r]/

/**
 * 转义单个 CSV 单元格：文本首字符落在危险集合时前置单引号（'）。
 * 数字原样返回（不会被当公式），故可对整行 .map(csvSafeCell) 统一应用而不破坏数值列。
 */
export function csvSafeCell(value: string | number): string | number {
  if (typeof value !== 'string') return value
  return CSV_INJECTION_LEADING.test(value) ? `'${value}` : value
}

/**
 * 导入文本清洗（姓名/备注）：去掉首部空白与制表/换行等控制符，
 * 并剥掉首部的公式触发字符（= + - @），避免上传文件里的注入载荷入库后再从 CSV 导出流出。
 * 仅作用于首部，正文中的符号保留。
 */
export function sanitizeImportText(value: string): string {
  return value
    .replace(/^\s+/, '')
    .replace(/^[=+\-@]+/, '')
    .trim()
}
