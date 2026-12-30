---
id: flags.common.faq
title: 灰度开关离线回退、缺字段与常见报错排查
type: faq
feature: flags
scope: end-user
locale: zh
aliases:
  - 客户端断网超过 5 分钟开关返回什么
  - 为什么提示发起人不可自审或循环依赖
  - 属性字段缺失或没传 subjectKey 会怎样
related_tools: [getClientFreshness, simulateEvaluation]
related_pages: [application]
prerequisites:
  - 已配置环境只读 SDK 访问令牌
negative:
  - SDK 基于轮询缓存，不承诺在断网瞬间同步紧停状态
  - 前端轻量求值接口不记录用户原始属性与个人敏感信息
last_verified: v1.11.0
---

# 灰度开关离线回退、缺字段与常见报错排查

## 客户端断网或拉取失败时如何回退？
- 服务端 SDK 建议每 **30 秒**携带 `If-None-Match` 拉取 `/api/sdk/v1/snapshot`；配置未变时服务端直接返回 `304 Not Modified`，几乎零流量开销。
- 短暂网络波动在 **5 分钟硬过期窗口**内继续使用最后一次良好快照；一旦离线超过 5 分钟，SDK 必须安全回退至开关配置的默认值（状态码标记 `offline_hard_expired`），避免使用过度陈旧的规则。

## 未传 subjectKey 或缺少属性字段会报错吗？
- **缺字段安全回退**：规则条件引用的属性缺失或为 `null` 时，该条件判定为不命中（`exists` 操作符同样返回 `false`），不会抛出异常。
- **未提供 subjectKey**：凡涉及 `< 100%` 比例分桶或多变体权重分配的规则都会被安全跳过（轨迹原因 `missing_subject_key`），绝不会随机命中，最终落入后续无比例规则或默认值。

## 常见 403 / 422 拦截原因
- **403 `self_approval_forbidden`**：生产变更或熔断恢复强制双人复核，请邀请另一位复核人在「发布历史」中审批。
- **422 `cycle_detected`**：前置依赖构成闭环（如 A→B→A 或 A→B→C→A），请调整依赖方向后重新保存。
- **422 `schedule_overlap`**：渐进扩量计划的时间窗与已有待执行阶段重叠，请错开计划时间。
