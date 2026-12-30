---
id: api-lab.navigation.menu-map
title: 接口调试工作台页面与功能入口导览
type: menu-map
feature: api-lab
scope: end-user
locale: zh
aliases:
  - 接口调试在哪打开
  - 怎么切换环境和开启白名单转发
  - 静态 Mock 和执行历史在哪里看
related_tools: [getMe, getDashboard, listCollections, listMockCoverage]
related_pages: [application]
prerequisites:
  - 工作台已安装接口调试应用
negative:
  - 分享与嵌入链接均限已登录成员查看只读文档，不对外暴露调试环境或个人令牌
last_verified: v1.11.0
---

# 接口调试工作台页面与功能入口导览

在工作台「应用中心」点击「接口调试（API Lab）」进入沉浸式工作台。顶栏持续展示当前选中的目标环境（生产环境带红色警示标签）及当前发送模式（浏览器直连 / 白名单转发）。

## 四个一级页签
- **集合（Collections）**：桌面端采用左侧集合目录树 + 右侧上下分栏请求/响应台；移动端自动切换列表与调试页。支持导入 OpenAPI/Postman、脱敏导出集合、打印接口文档、批量移动目录、批量迁移变量名、查看修订历史差异、分享只读文档二维码与嵌入代码、推送契约变更到群聊及一键转任务。
- **环境（Environments）**：管理开发、预发、生产及自定义环境基址；配置环境公共变量与敏感变量键名声明；在个人浏览器内存中按环境独立填写临时敏感值；管理员可按需启停白名单受控转发开关。
- **Mock**：集中管理独立命名空间静态 Mock 路由（`/mock/{namespace}/*`），查看路由优先级、状态机（草稿/启用/暂停/到期）、命名场景、访问密钥、限速配额与覆盖率。
- **历史（History）**：查看本人近 7 天（最多 200 条）脱敏请求执行历史，以及系统审计事件；支持一键清空历史并同步清空浏览器内存中的个人敏感值。
