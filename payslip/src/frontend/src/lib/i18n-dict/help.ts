import type { Dict } from './index'

export const help: Dict = {
  // 弹层标题与说明
  'help.modal.title': { zh: '帮助说明', en: 'Help' },
  'help.modal.description': {
    zh: '逐个功能的用途与用法说明（面向管理员，含「员工怎么用」一节）。',
    en: 'A feature-by-feature guide to what each tool does and how to use it (for admins, including a "For employees" section).',
  },
  'help.intro': {
    zh: '本插件是工资条「发放 / 展示 / 签收」工具，',
    en: 'This plugin is a tool for issuing, viewing and acknowledging payslips. It ',
  },
  'help.intro.highlight': { zh: '不含算薪引擎', en: 'has no payroll engine' },
  'help.intro.tail': {
    zh: '——不代算个税、社保、累计预扣。所有金额均由管理员算好后录入或导入，系统只做存储、展示、通知、签收与导出。',
    en: ' — it does not compute income tax, social insurance or cumulative withholding for you. All amounts are calculated by the admin beforehand and then entered or imported; the system only handles storage, display, notification, acknowledgement and export.',
  },

  // 角色与权限
  'help.roles.title': { zh: '角色与权限', en: 'Roles & permissions' },
  'help.roles.p1': {
    zh: '管理员＝安装应用时选定的成员（留空时由系统管理员担任）。只有管理员能发放、编辑、撤回工资条，看到统计、设置与本帮助里的全部功能。',
    en: 'An admin is a member chosen when the app was installed (defaults to system administrators if left empty). Only admins can issue, edit and revoke payslips and access the statistics, settings and every feature described in this help.',
  },
  'help.roles.p2': {
    zh: '员工只能看到发给自己的、已发放的工资条，进行查看、签收与提异议，看不到他人数据与任何管理入口。',
    en: 'Employees can only see issued payslips addressed to them — to view, acknowledge or raise a dispute. They cannot see anyone else’s data or any admin entry point.',
  },

  // 发放工资条
  'help.issue.title': { zh: '发放工资条', en: 'Issuing payslips' },
  'help.issue.p1': {
    zh: '点右上角「发放工资条」，选员工与工资月份，逐项录入收入项与扣除项，系统自动算出应发合计、扣除合计与实发。',
    en: 'Click "Issue payslip" at the top right, pick the employee and pay month, and enter each earning and deduction item. The system automatically totals gross pay, deductions and net pay.',
  },
  'help.issue.p2': {
    zh: '免责声明：本插件不代算个税、社保、累计预扣等。所有金额都需你在外部算好后录入或导入，系统只负责存储、展示、通知、签收与导出。',
    en: 'Disclaimer: this plugin does not calculate income tax, social insurance, cumulative withholding and the like. You must work out every amount externally and then enter or import it; the system only stores, displays, notifies, collects acknowledgements and exports.',
  },
  'help.issue.p3': {
    zh: '金额按「元」录入，底层以「分」存储，避免浮点误差。可先存为草稿，确认无误后再发放；发放时会按通知模板私信员工。',
    en: 'Amounts are entered in yuan but stored as cents internally to avoid floating-point errors. You can save a draft first and issue it once verified; issuing sends the employee a direct message based on the notification template.',
  },

  // 编辑、撤回与状态
  'help.edit.title': { zh: '编辑、撤回与状态', en: 'Editing, revoking & statuses' },
  'help.edit.p1': {
    zh: '每条工资条有四种状态：草稿、定时、已发放、已撤回。在卡片右侧「更多」菜单可按当前状态执行可用操作。',
    en: 'Each payslip has one of four statuses: draft, scheduled, issued and revoked. The "More" menu on the right of each card offers the actions available for the current status.',
  },
  'help.edit.p2': {
    zh: '已发放可「撤回」或「转为草稿」；撤回后员工不再看到该条，更正后可重新发放。已被员工签收的工资条再撤回 / 重发需二次确认。',
    en: 'An issued payslip can be revoked or turned back into a draft; once revoked the employee no longer sees it, and you can re-issue after corrections. Revoking or re-issuing a payslip the employee has already acknowledged requires a second confirmation.',
  },
  'help.edit.p3': {
    zh: '「备注 / 通知」可给工资条追加备注并选择是否私信员工；「编辑」可修改明细，「删除」会彻底移除该条。',
    en: '"Remark / notify" lets you add a note to a payslip and optionally message the employee; "Edit" changes the line items, and "Delete" removes the payslip entirely.',
  },

  // 批量发放
  'help.batch.title': {
    zh: '批量发放（导入 Excel / CSV）',
    en: 'Batch issuing (import Excel / CSV)',
  },
  'help.batch.p1': {
    zh: '「批量发放」可上传 .xlsx 或 .csv 一次性为多名员工建条。弹层内可下载标准模板，首行为表头。',
    en: '"Batch issue" lets you upload an .xlsx or .csv to create payslips for many employees at once. You can download a standard template inside the dialog; the first row is the header.',
  },
  'help.batch.p2': {
    zh: '字段对应：用「用户ID / 邮箱 / 姓名」任一列定位员工（优先用户ID），「月份」列填 YYYY-MM（留空则用弹层统一选定的月份）。其余每一列即一个明细项，表头为项目名，单元格填「元」金额。',
    en: 'Field mapping: identify each employee by a "User ID / Email / Name" column (User ID takes priority); the "Month" column uses YYYY-MM (leave blank to use the month selected in the dialog). Every other column is a line item — the header is the item name and each cell holds the amount in yuan.',
  },
  'help.batch.p3': {
    zh: '列名以 [扣] 结尾或以 - 开头会被识别为扣除项，否则记为收入项；单元格空 / 0 / 非数字表示该员工不含此项，允许各人明细不同。',
    en: 'A column whose name ends with "[扣]" or starts with "-" is treated as a deduction, otherwise as an earning. A blank, 0 or non-numeric cell means the item does not apply to that employee, so line items can differ per person.',
  },
  'help.batch.p4': {
    zh: '上传后先做校验，逐行显示能否匹配到员工、金额是否合法，确认无误再提交。可整批立即发放或设为定时发放，到期由系统自动发出。',
    en: 'After uploading, the file is validated row by row, showing whether each employee was matched and whether the amounts are valid, so you can confirm before submitting. The whole batch can be issued immediately or scheduled, with the system sending it automatically when due.',
  },

  // 定时发放
  'help.schedule.title': { zh: '定时发放', en: 'Scheduled issuing' },
  'help.schedule.p1': {
    zh: '发放工资条或批量发放时可选择未来的发放时间，工资条进入「定时」状态。「定时」入口可查看所有待发条目，并随时改期或取消。',
    en: 'When issuing a single or batch payslip you can pick a future send time, which puts the payslip into "Scheduled" status. The "Scheduled" view lists every pending item, where you can reschedule or cancel at any time.',
  },
  'help.schedule.p2': {
    zh: '系统每分钟检查一次，到期自动发放并按通知模板私信员工；若到期时触发成本阈值，会被拦截并记入操作记录，需人工确认后再发。',
    en: 'The system checks every minute and, when due, issues automatically and messages the employee using the notification template. If a cost threshold is triggered at that moment, the send is blocked and logged in the activity log, awaiting manual confirmation.',
  },

  // 工资项模板
  'help.template.title': { zh: '工资项模板', en: 'Pay-item templates' },
  'help.template.p1': {
    zh: '「模板」可预设常用的工资项组合（如基本工资、绩效、社保、个税），每项可设默认金额也可留空。',
    en: '"Templates" let you preset common combinations of pay items (e.g. base salary, performance, social insurance, income tax), each with an optional default amount.',
  },
  'help.template.p2': {
    zh: '录入工资条时套用模板即可快速带出明细项，再按实际金额微调，减少重复输入。模板只影响录入便捷度，不参与任何计算。',
    en: 'Applying a template while entering a payslip quickly fills in the line items, which you then fine-tune to the actual amounts — saving repetitive typing. Templates only ease data entry and take no part in any calculation.',
  },

  // 统计看板
  'help.stats.title': {
    zh: '统计看板与成本预警',
    en: 'Dashboard & cost alerts',
  },
  'help.stats.p1': {
    zh: '「看板」按月汇总应发 / 扣除 / 实发、人数与趋势，帮助核对整月发放情况。',
    en: 'The "Dashboard" summarises gross, deductions, net pay, headcount and trends by month to help you reconcile each month’s payouts.',
  },
  'help.stats.p2': {
    zh: '「看板设置」里可设人力成本预警阈值：月度总成本上限与单人月实发上限，留空表示不启用。超阈值时看板与发放后会以红色横幅提示。',
    en: 'In "Dashboard settings" you can set cost-alert thresholds: a monthly total-cost cap and a per-person monthly net-pay cap (leave blank to disable). Exceeding a threshold shows a red banner on the dashboard and after issuing.',
  },
  'help.stats.p3': {
    zh: '「看板设置」里还可填企业抬头，用于发薪凭证与薪资证明的公司名称；留空则显示占位「【公司名称】」。',
    en: '"Dashboard settings" also lets you enter the company header used as the company name on pay vouchers and salary certificates; if left blank, the placeholder "[Company name]" is shown.',
  },

  // 未查看 / 通知失败 / 催办
  'help.notify.title': {
    zh: '未查看、通知失败与催办',
    en: 'Unviewed, failed notifications & reminders',
  },
  'help.notify.p1': {
    zh: '「未查看」列出已发放但员工尚未打开的工资条，便于跟进。在工资条卡片或列表里可对未查看的员工「催办」，再发一条提醒私信。',
    en: '"Unviewed" lists issued payslips employees have not yet opened, so you can follow up. From a card or the list you can send an unviewed employee a "Reminder" — another nudge by direct message.',
  },
  'help.notify.p2': {
    zh: '「通知失败」列出发放 / 重发时私信未送达的记录（多因机器人未就绪或员工不可达），可在此重发通知。',
    en: '"Failed notifications" lists payslips whose direct message did not arrive when issued or re-issued (usually because the bot was not ready or the employee was unreachable); you can resend the notification here.',
  },

  // 异议处理
  'help.dispute.title': { zh: '异议处理', en: 'Handling disputes' },
  'help.dispute.p1': {
    zh: '员工对已发放工资条的金额有疑问时可「提异议」，管理员在「异议」入口集中查看所有未决与已决异议。',
    en: 'When an employee questions an amount on an issued payslip they can "Raise a dispute"; admins review all open and resolved disputes in one place under "Disputes".',
  },
  'help.dispute.p2': {
    zh: '管理员可逐条回复并与员工往返沟通，确认处理完成后标记为已解决。异议的提交、回复、解决都会留痕。',
    en: 'Admins can reply to each dispute, go back and forth with the employee, and mark it resolved once settled. Submitting, replying to and resolving a dispute are all recorded.',
  },

  // 通知设置
  'help.bot.title': {
    zh: '通知设置（机器人与通知模板）',
    en: 'Notification settings (bot & templates)',
  },
  'help.bot.p1': {
    zh: '通知通过机器人私信发送。机器人在首次发送时自动创建并保存凭据，通常无需手动配置 token。',
    en: 'Notifications are sent as direct messages via a bot. The bot is created and its credentials saved automatically on the first send, so you usually do not need to configure a token by hand.',
  },
  'help.bot.p2': {
    zh: '「通知模板」可自定义发放 / 重发时私信的文案，编辑时右侧实时预览。支持占位符，发送时自动替换为真实值：{nickname} 员工昵称、{period} 工资月份、{gross} 应发合计、{deduction} 扣除合计、{net} 实发、{remark} 备注。',
    en: '"Notification templates" let you customise the message sent when issuing or re-issuing, with a live preview on the right while editing. Placeholders are supported and replaced with real values on send: {nickname} employee nickname, {period} pay month, {gross} gross total, {deduction} deduction total, {net} net pay, {remark} remark.',
  },

  // 查看密码
  'help.viewpw.title': { zh: '查看密码', en: 'View password' },
  'help.viewpw.p1': {
    zh: '「查看密码」可为员工端开启二次口令：开启后员工进入需先输入你设置的密码才能看到工资条，适用于共享设备等场景。',
    en: '"View password" adds a second passphrase on the employee side: once enabled, employees must enter the password you set before they can see their payslips — handy for shared devices and similar cases.',
  },
  'help.viewpw.p2': {
    zh: '密码以哈希存储，系统不保存明文；留空即关闭此保护。',
    en: 'The password is stored as a hash; the system never keeps the plaintext. Leave it blank to turn this protection off.',
  },

  // 操作记录
  'help.audit.title': {
    zh: '操作记录（审计日志）',
    en: 'Activity log (audit trail)',
  },
  'help.audit.p1': {
    zh: '「操作记录」按时间倒序留痕所有管理写操作：发放 / 撤回 / 删除、批量提交、模板与设置变更、异议处理、备份与还原等，并记录操作人。',
    en: 'The "Activity log" records every admin write action in reverse-chronological order — issuing, revoking and deleting, batch submissions, template and setting changes, dispute handling, backups and restores — along with who performed it.',
  },
  'help.audit.p2': {
    zh: '撤回、删除、超阈值放行等高危动作会标红，便于事后追溯。仅管理员可见。',
    en: 'High-risk actions such as revoking, deleting and overriding a threshold are highlighted in red for easy auditing. Visible to admins only.',
  },

  // 数据备份与还原
  'help.backup.title': { zh: '数据备份与还原', en: 'Backup & restore' },
  'help.backup.p1': {
    zh: '「数据备份」可一键生成整库快照（含手写签名、异议、审计与全部设置），并下载到本地。备份存于服务器数据卷内，请定期下载到卷外——卷损坏时才能据此恢复。',
    en: '"Backup" creates a full-database snapshot in one click — including handwritten signatures, disputes, the audit trail and all settings — and lets you download it. Backups live on the server’s data volume, so download them off the volume regularly; that is your only way to recover if the volume is damaged.',
  },
  'help.backup.p2': {
    zh: '还原会用所选备份整体覆盖当前数据库，现有工资条 / 签名 / 异议 / 设置都将被替换为该备份时间点的状态，且不可恢复，请谨慎操作。',
    en: 'Restoring overwrites the entire current database with the selected backup: existing payslips, signatures, disputes and settings are all replaced with their state at that backup’s point in time. This cannot be undone — proceed with care.',
  },

  // 自动化
  'help.auto.title': {
    zh: '自动化：定时发放与每日备份',
    en: 'Automation: scheduled issuing & daily backup',
  },
  'help.auto.p1': {
    zh: '定时到期自动发放：系统每分钟扫描到期的「定时」工资条并自动发出，超成本阈值的会被拦截待人工确认。',
    en: 'Automatic scheduled issuing: every minute the system scans for due "Scheduled" payslips and sends them automatically; any that exceed a cost threshold are held for manual confirmation.',
  },
  'help.auto.p2': {
    zh: '每日自动备份：每天北京时间凌晨 03:00 自动整库备份一次（容器时区 TZ=PRC），仅保留最近 7 份，更早的自动清理。自动备份与手动备份共用同一列表。',
    en: 'Daily automatic backup: a full-database backup runs once a day at 03:00 Beijing time (container timezone TZ=PRC), keeping only the most recent 7 and pruning older ones automatically. Automatic and manual backups share the same list.',
  },

  // 薪资证明与导出
  'help.export.title': {
    zh: '薪资证明与导出',
    en: 'Salary certificates & export',
  },
  'help.export.p1': {
    zh: '单条工资条展开后可「导出 PDF」或「打印」。基于已发放记录还可生成员工「薪资证明」PDF，含企业抬头与盖章位占位。',
    en: 'Expand a single payslip to "Export PDF" or "Print". From issued records you can also generate an employee "Salary certificate" PDF, complete with the company header and a stamp placeholder.',
  },
  'help.export.p2': {
    zh: '管理员可为任意员工开具，员工只能开具本人的。',
    en: 'Admins can issue one for any employee; an employee can only issue their own.',
  },

  // 员工怎么用
  'help.employee.title': { zh: '员工怎么用', en: 'For employees' },
  'help.employee.p1': {
    zh: '员工打开插件即可看到发给自己的工资条，展开查看明细；若开启了查看密码需先输入口令。',
    en: 'Opening the plugin shows employees the payslips addressed to them; expand one to see the details. If a view password is enabled, they must enter it first.',
  },
  'help.employee.p2': {
    zh: '确认无误后手写签名「确认签收」；对金额有疑问可「提异议」与管理员沟通。员工还可导出本人工资条 PDF 或开具薪资证明。',
    en: 'Once everything checks out, they sign by hand to "Acknowledge"; if an amount looks wrong they can "Raise a dispute" to discuss it with an admin. Employees can also export their own payslip as a PDF or generate a salary certificate.',
  },
}
