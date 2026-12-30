---
id: api-lab.workflow.howto
title: 导入 OpenAPI/Postman、脱敏存样例与发布静态 Mock
type: howto
feature: api-lab
scope: end-user
locale: zh
aliases:
  - 怎么导入 OpenAPI 或 Postman 集合
  - 如何从响应创建静态 Mock 路由
  - 怎么保存脱敏响应示例
related_tools: [listCollections, compareSpec, listMockCoverage]
related_pages: [application]
prerequisites:
  - 已在工作台打开接口调试应用
negative:
  - 导入 OpenAPI 时严禁拉取远程 $ref 链接，避免 SSRF 风险
  - 导入 Postman v2.1 时严禁执行任何 pre-request 或 test 脚本
  - 静态 Mock 仅返回固定状态码与安全数据类型，不做真实流量转发
last_verified: v1.11.0
---

# 导入 OpenAPI/Postman、脱敏存样例与发布静态 Mock

## 1. 导入接口规范
1. 在「集合」页签点击「导入规范」，选择 `OpenAPI 3.0/3.1 (JSON/YAML)` 或 `Postman Collection v2.1`。
2. 粘贴规范内容或选择本地文件，点击「预览差异」。
3. 系统按 `method + path` 自动比对已有请求，列出新增项、冲突更新项、被跳过的 Postman 脚本清单以及 OpenAPI 3.1 保留原结构的未支持特性清单。
4. 核对无误后确认应用，即可生成集合目录、请求模板与自动脱敏的示例响应。

## 2. 调试并保存脱敏响应示例
1. 在顶栏确认目标环境（生产环境带显著警示标识；写操作发送前需二次确认）。
2. 如需个人令牌，在「环境」或请求台授权区临时输入（仅驻留当前浏览器内存）。
3. 点击「发送」；如需中断可点击「取消」，取消后绝不自动重试写操作。
4. 在响应面板点击「存为脱敏示例」，在抽屉中逐项检查被自动拦截脱敏的敏感字段，确认后保存为团队共享样例。

## 3. 一键发布独立命名空间静态 Mock
1. 在已保存的脱敏示例或「Mock」页签中点击「从样例创建 Mock」，指定独立命名空间与路径模板（如 `/mock/order-demo/orders/summary`）。
2. 系统自动进行路由冲突预检：同命名空间同方法下，**精确静态路径严格优先于变量模板路径**（`/orders/summary` 优先于 `/orders/{id}`）。
3. 按需添加多命名场景（调用时传 `X-Mock-Scenario` 头切换）、设置短延时（不超过 3000ms）、访问密钥与到期时间，启用后即可供前端联调使用。
