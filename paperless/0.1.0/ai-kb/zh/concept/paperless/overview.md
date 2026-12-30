---
id: paperless-overview.concept
title: 票证归档概念与角色权限模型
type: concept
feature: paperless
scope: end-user
locale: zh
aliases:
  - 票证归档是做什么的
  - 电子阅览和原件借出有什么区别
  - 密级和角色怎么划分
  - 什么是最新有效版和保留冻结
related_tools: [getMe, getDashboard, searchAuthorizedDocs, listExpiring, getCustodyStatus, previewBundle]
related_pages: [application]
negative:
  - 不替代通用网盘、合同回款台账、财务发票查重或电子签章系统
  - AI 助手默认仅查看权限内元数据，不能直接读取绝密文件正文、执行销毁或外发分享
last_verified: "0.1.0"
---

# 票证归档核心概念

## 1. 定位与角色分工
- **档案管理员 / 首席档案员（admin / archivist）**：管理法人卷宗（Fonds）、类别模板、密级授权、保留冻结及销毁核准。
- **续证责任人（owner）**：负责名下证照的到期续证、版本替代与离职交接；发起销毁须由另一名独立审批人核准。
- **部门成员（viewer）**：默认按所属部门查阅对应卷宗内「公开 / 内部」档案，无法获知更高密级档案的存在性。
- **导出人（exporter）**：可在授权密级范围内下载文件或按资质清单打包 ZIP。
- **独立审计员（auditor）**：只读查看脱敏审计事件，不可查阅或下载档案正文与附件。

## 2. 电子阅览权限与纸质原件借出完全分轨
- **电子临时授权（Access Grant）**：限定指定成员、指定版本、用途、水印与到期时间，支持勾选是否允许下载及随时撤权。
- **纸质原件借还（Physical Custody & Loans）**：按柜位卷号与条码记录纸质原件的在柜、借出、归还待验与遗失处置；单件实物同一时刻最多一笔在借。
- **互不阻塞**：纸质原件外出核验期间，有权限成员仍可在线查阅或下载电子归档副本；且新证登记生效时不会清除旧版原件尚未归还的实物借阅记录。

## 3. 密级与保留冻结
- 密级严格分为四档：`公开 (public)` < `内部 (internal)` < `机密 (confidential)` < `绝密 (secret)`。
- **涉密禁外发**：机密与绝密档案严禁生成外部水印分享链接或嵌入代码。
- **保留冻结（Retention Hold）**：审计或法务取证期间对档案施加保留冻结后，任何销毁操作均会被系统拦截，直至管理员解除全部生效冻结并经独立审批人核准。
