# 员工排班 (`shift`)

面向门店、客服中心、仓库与诊所的一线员工排班工作台，采用 **MoonBit 1.0 Native** 单二进制后端 + **SQLite WAL** + **React 19 + Vite + Tailwind CSS v4**。

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="员工排班 (`shift`)界面预览" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## 核心能力
- **门店规则与岗位资格**：支持门店时区、营业时段、最小休息间隔、最大连续工时，以及班次开始时点的岗位资格到期强校验。
- **不可变版本排班表**：支持 `draft → review → published → active → closed` 状态机、公平轮换智能补齐试算预览、发布前缺口显式确认与历史版本回看。
- **跨午夜工时切分**：例如 `22:00–06:00` 跨午夜班次按门店时区自动拆分统计至当日与次日。
- **换班双门禁**：目标同事同意后保持 `accepted` 态不改排班，须经主管审批通过后原子更新生效。
- **出勤核验与交接导出**：支持实际到岗/迟到/早退/缺勤/替班确认及去重附件留证（≤20 MB），支持保留工号前导零与口径时区说明的 CSV 导出（仅供导出，不直接写入薪资）。
- **权限与离职隔离**：普通员工仅查看和操作本人班次、换班与出勤；离职后撤销未来访问并保留历史快照。
