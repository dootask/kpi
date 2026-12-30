# 更新日志

## 0.1.0（2026-05-06）
- 首次发布保修服务插件（MoonBit 1.0 Native 单二进制 + SQLite WAL + React 19 SPA）。
- 支持按生效日冻结的保修政策及多版本发布，确保后续政策版本变更绝不追溯影响历史资格判定。
- 支持在保序列号/批次台账登记与 CSV 预览校验导入（逐行返回错误定位）。
- 实现完整保修案件状态机（`received → verifying → eligible/ineligible → authorized → in_repair → awaiting_customer → completed → closed`，支持 `on_hold` 与 `reopened`）。
- 强制授权额度守恒（`approved = used + cancelled + remaining`）、维修记录修订与测试/豁免门禁、换新与旧件一对一序列关联、客户确认关闭门禁，以及 90 天同故障自动关联升级（不合并原案）。
- 提供固定已关闭案件分母的保修分析报表、导出防公式注入 CSV、附件随机键去重与下载再鉴权、本地通知 Outbox 失败可见可重试、幂等键保护、保存视图与 AI 只读核对助手。
